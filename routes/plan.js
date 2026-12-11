const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const E = require('../shared/planEngine');
const { buildReportHtml, buildCsv, executiveSummary } = require('../utils/planReport');

const router = express.Router({ mergeParams: true });

let Anthropic = null;
try { Anthropic = require('@anthropic-ai/sdk'); } catch { /* mode local */ }
const client = () => (process.env.ANTHROPIC_API_KEY && Anthropic ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }) : null);

function getProject(id) { return db.data.projects.find((p) => p.id === id); }
function getRec(id) { return db.data.plans.find((p) => p.projectId === id); }
function analyse(plan) {
  const R = E.compute(plan), scen = E.scenarios(plan), sens = E.sensitivity(plan), D = E.diagnose(R, scen);
  return { R, scen, sens, D };
}
function vsActual(projectId, R) {
  const tx = db.data.transactions.filter((t) => t.projectId === projectId);
  return E.planVsActual(R, tx);
}

// GET /api/projects/:projectId/plan
router.get('/', async (req, res) => {
  await db.read();
  const project = getProject(req.params.projectId);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });
  const rec = getRec(project.id);
  if (!rec) return res.json({ exists: false, template: project.template || 'autre' });
  const { R, D } = analyse(rec.plan);
  res.json({ exists: true, plan: rec.plan, updatedAt: rec.updatedAt, applied: rec.applied || null, aiReview: rec.aiReview || null, score: D.score, verdict: D.verdict, vsActual: vsActual(project.id, R) });
});

// PUT /api/projects/:projectId/plan — enregistre (normalise) le plan
router.put('/', async (req, res) => {
  await db.read();
  const project = getProject(req.params.projectId);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });
  if (!req.body || typeof req.body.plan !== 'object') return res.status(400).json({ error: 'Plan manquant.' });
  const plan = E.normalizePlan(req.body.plan);
  let rec = getRec(project.id);
  if (!rec) { rec = { id: nanoid(), projectId: project.id }; db.data.plans.push(rec); }
  rec.plan = plan; rec.updatedAt = new Date().toISOString(); rec.aiReview = null;
  if (plan.template) project.template = plan.template;
  await db.write();
  const { D } = analyse(plan);
  res.json({ ok: true, plan, updatedAt: rec.updatedAt, score: D.score, verdict: D.verdict });
});

router.delete('/', async (req, res) => {
  await db.read();
  db.data.plans = db.data.plans.filter((p) => p.projectId !== req.params.projectId);
  await db.write();
  res.status(204).end();
});

// GET /report — document imprimable (HTML), ?print=1 déclenche l'impression
router.get('/report', async (req, res) => {
  await db.read();
  const project = getProject(req.params.projectId), rec = project && getRec(project.id);
  if (!rec) return res.status(404).send('Aucun business plan pour ce projet.');
  const a = analyse(rec.plan);
  res.type('html').send(buildReportHtml({ project, ...a, aiText: rec.aiReview, owner: db.data.settings.ownerName, autoprint: req.query.print === '1' }));
});

router.get('/export.csv', async (req, res) => {
  await db.read();
  const project = getProject(req.params.projectId), rec = project && getRec(project.id);
  if (!rec) return res.status(404).json({ error: 'Aucun business plan.' });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="business-plan-${project.name.replace(/[^\w-]+/g, '_')}.csv"`);
  res.send(buildCsv(project, E.compute(rec.plan)));
});

// POST /ai-review — avis critique sur les hypothèses (IA si clé configurée, sinon analyse locale)
router.post('/ai-review', async (req, res) => {
  await db.read();
  const project = getProject(req.params.projectId), rec = project && getRec(project.id);
  if (!rec) return res.status(404).json({ error: 'Aucun business plan.' });
  const { R, scen, D } = analyse(rec.plan);
  const cur = project.currency;
  let text, mode = 'local';
  const c = client();
  if (c) {
    try {
      const payload = {
        activite: rec.plan.template, lieu: rec.plan.identity.location, offres: rec.plan.offers.map((o) => ({ nom: o.name, prix: o.price, coutUnitaire: o.unitCost, volumeMensuel: o.monthlyVolume })),
        investissement: R.investmentTotal, chargesFixesMensuelles: rec.plan.fixedCosts.reduce((s, x) => s + x.monthly, 0),
        financement: rec.plan.financing, hypotheses: rec.plan.assumptions,
        resultats: { caAn1: R.yearly[0].rev, netTotal: R.totals.net, tresorerieMin: R.minCash, recuperationMois: R.paybackMonth, van: R.npv, tri: R.irr, seuilMensuel: R.bepMonthly },
        scenarios: scen, diagnostic: D.findings.map((f) => `${f.level}: ${f.title}`),
      };
      const r = await c.messages.create({
        model: 'claude-sonnet-4-6', max_tokens: 900,
        system: `Tu es un conseiller en création d'entreprise expérimenté en Afrique francophone (devise ${cur}). Tu relis un business plan prévisionnel. En français, sans mise en forme markdown lourde : 1) dis si les hypothèses te paraissent réalistes ou optimistes (ventes, marges, montée en charge), en citant les chiffres ; 2) liste les 3 risques majeurs ; 3) donne 3 actions concrètes pour fiabiliser le projet. Reste honnête et direct, max 250 mots.`,
        messages: [{ role: 'user', content: JSON.stringify(payload) }],
      });
      text = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'); mode = 'live';
    } catch (e) { text = null; }
  }
  if (!text) {
    const bad = D.findings.filter((f) => f.level === 'bad'), warn = D.findings.filter((f) => f.level === 'warn');
    text = executiveSummary(project, R, D, cur) + '\n\n' +
      (bad.length ? 'Points bloquants :\n' + bad.map((f) => '• ' + f.title + ' — ' + f.text).join('\n') + '\n\n' : '') +
      (warn.length ? 'Points de vigilance :\n' + warn.map((f) => '• ' + f.title + ' — ' + f.text).join('\n') + '\n\n' : '') +
      '(Analyse automatique locale — connectez une clé ANTHROPIC_API_KEY pour obtenir en plus un avis critique rédigé par l\'IA.)';
  }
  rec.aiReview = text; await db.write();
  res.json({ text, mode });
});

// POST /apply — transforme le plan en actions : états de besoin (investissements) + objectif mensuel
router.post('/apply', async (req, res) => {
  await db.read();
  const project = getProject(req.params.projectId), rec = project && getRec(project.id);
  if (!rec) return res.status(404).json({ error: 'Aucun business plan.' });
  const R = E.compute(rec.plan);
  let created = 0;
  for (const inv of rec.plan.investments.filter((i) => i.amount > 0)) {
    const label = `Investissement : ${inv.label}`;
    if (db.data.needs.some((n) => n.projectId === project.id && n.label === label && n.auto === 'plan')) continue;
    db.data.needs.push({ id: nanoid(), projectId: project.id, label, estimatedCost: inv.amount, status: 'to_buy', auto: 'plan', createdAt: new Date().toISOString() });
    created++;
  }
  const ref = R.months[Math.min(2, R.months.length - 1)];
  project.monthlyGoal = Math.round(ref.rev);
  rec.applied = new Date().toISOString();
  await db.write();
  res.json({ needsCreated: created, monthlyGoal: project.monthlyGoal });
});

module.exports = router;
