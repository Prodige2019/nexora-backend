// shared/planReport.js — Génère le business plan en document HTML imprimable (A4) + export CSV.
// Partagé : serveur Node (route /report) et application mobile (aperçu local).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./planEngine'));
  else root.NexoraReport = factory(root.NexoraPlan);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nl = (s) => esc(s).replace(/\n/g, '<br>');

// Résumé exécutif rédigé automatiquement à partir des chiffres (sans IA).
function executiveSummary(project, R, D, cur) {
  const P = R.plan, y1 = R.yearly[0], yl = R.yearly[R.years - 1];
  const parts = [];
  parts.push(`Le projet « ${project.name} »${P.identity.location ? ' (' + P.identity.location + ')' : ''} nécessite un investissement initial de ${E.fmt(R.investmentTotal, cur)}, financé à ${R.selfFinancingPct.toFixed(0)} % par fonds propres et subventions${R.loanTotal > 0 ? ' et à ' + (100 - R.selfFinancingPct).toFixed(0) + ' % par emprunt' : ''}.`);
  parts.push(`Le chiffre d'affaires prévisionnel atteint ${E.fmt(y1.rev, cur)} la première année et ${E.fmt(yl.rev, cur)} en année ${R.years}, pour un résultat net cumulé de ${E.fmt(R.totals.net, cur)} sur ${R.years} an(s).`);
  if (R.bepMonthly) parts.push(`Le seuil de rentabilité est de ${E.fmt(R.bepMonthly, cur)} de ventes par mois${R.bepUnitsMonthly ? ' (environ ' + E.fmt(R.bepUnitsMonthly) + ' ventes/mois au prix moyen)' : ''}.`);
  parts.push(R.paybackMonth !== null ? `L'investissement est récupéré au bout de ${R.paybackMonth} mois.` : `L'investissement n'est pas intégralement récupéré sur la période étudiée.`);
  parts.push(`Évaluation globale NEXORA : ${D.verdict} (${D.score}/100).`);
  return parts.join(' ');
}

function table(headers, rows, cls) {
  return `<table class="${cls || ''}"><thead><tr>${headers.map((h, i) => `<th${i ? ' class="r"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr class="${r.cls || ''}">${r.cells.map((c, i) => `<td${i ? ' class="r"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function buildReportHtml({ project, R, scen, sens, D, aiText, owner, autoprint }) {
  const cur = project.currency || 'FCFA', P = R.plan, f = (n) => E.fmt(n);
  const today = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const lt = { text: '#475569', grid: 'rgba(100,116,139,.3)' };
  const yearsLbl = R.yearly.map((y) => 'Année ' + y.year);

  const annual = table(['Poste (' + cur + ')', ...yearsLbl], [
    { cells: ['Chiffre d\'affaires', ...R.yearly.map((y) => f(y.rev))], cls: 'b' },
    { cells: ['– Achats / coût des produits', ...R.yearly.map((y) => f(y.cogs))] },
    { cells: ['– Frais variables', ...R.yearly.map((y) => f(y.variable))] },
    { cells: ['= Marge brute', ...R.yearly.map((y) => f(y.grossMargin))], cls: 'b' },
    { cells: ['– Charges fixes', ...R.yearly.map((y) => f(y.fixed))] },
    { cells: ['= Excédent brut d\'exploitation (EBE)', ...R.yearly.map((y) => f(y.ebitda))], cls: 'b' },
    { cells: ['– Amortissements', ...R.yearly.map((y) => f(y.dep))] },
    { cells: ['– Intérêts d\'emprunt', ...R.yearly.map((y) => f(y.interest))] },
    { cells: ['– Impôts', ...R.yearly.map((y) => f(y.tax))] },
    { cells: ['= Résultat net', ...R.yearly.map((y) => f(y.net))], cls: 'b tot' },
    { cells: ['Marge nette', ...R.yearly.map((y) => y.netMarginPct.toFixed(1) + ' %')] },
    { cells: ['Trésorerie en fin d\'année', ...R.yearly.map((y) => f(y.endCash))] },
  ]);

  const invest = table(['Investissement', 'Montant', 'Amortissement'], [
    ...P.investments.filter((i) => i.amount > 0).map((i) => ({ cells: [esc(i.label), f(i.amount) + ' ' + cur, i.lifespanYears > 0 ? i.lifespanYears + ' an(s)' : 'non amorti'] })),
    { cells: ['Total', f(R.investmentTotal) + ' ' + cur, ''], cls: 'b tot' },
  ]);
  const fin = table(['Ressource', 'Montant', 'Part'], [
    ...(P.financing.ownFunds > 0 ? [{ cells: ['Apport personnel', f(P.financing.ownFunds) + ' ' + cur, (P.financing.ownFunds / R.financingTotal * 100).toFixed(0) + ' %'] }] : []),
    ...(P.financing.grant > 0 ? [{ cells: ['Subvention / don', f(P.financing.grant) + ' ' + cur, (P.financing.grant / R.financingTotal * 100).toFixed(0) + ' %'] }] : []),
    ...P.financing.loans.filter((l) => l.amount > 0).map((l) => ({ cells: [`${esc(l.label)} — ${l.ratePct} % sur ${l.months} mois`, f(l.amount) + ' ' + cur, (l.amount / R.financingTotal * 100).toFixed(0) + ' %'] })),
    { cells: ['Total ressources', f(R.financingTotal) + ' ' + cur, ''], cls: 'b tot' },
  ]);
  const offers = table(['Offre', 'Prix', 'Coût unitaire', 'Marge unitaire', 'Volume / mois'], P.offers.map((o) => ({
    cells: [esc(o.name) + ' <small>(' + esc(o.unit) + ')</small>', f(o.price), f(o.unitCost), f(o.price - o.unitCost) + (o.price > 0 ? ' (' + ((o.price - o.unitCost) / o.price * 100).toFixed(0) + ' %)' : ''), f(o.monthlyVolume)],
  })));
  const fixed = table(['Charge fixe', 'Par mois'], [
    ...P.fixedCosts.filter((c) => c.monthly > 0).map((c) => ({ cells: [esc(c.label), f(c.monthly) + ' ' + cur] })),
    { cells: ['Total charges fixes mensuelles', f(P.fixedCosts.reduce((s, c) => s + c.monthly, 0)) + ' ' + cur], cls: 'b tot' },
  ]);
  const sc = table(['Scénario', 'CA année 1', 'Résultat cumulé', 'Trésorerie min.', 'Récupération', 'VAN'], Object.values(scen).map((s) => ({
    cells: [`<b>${esc(s.label)}</b>`, f(s.revenueY1), f(s.netTotal), f(s.minCash), s.paybackMonth !== null ? s.paybackMonth + ' mois' : 'jamais', f(s.npv)],
  })));
  const sensT = table(['Si… (effet sur le résultat cumulé)', '-20 %', '-10 %', '+10 %', '+20 %'], sens.map((r) => ({
    cells: [esc(r.label), ...r.cells.map((c) => (c.netDelta >= 0 ? '+' : '') + f(c.netDelta))],
  })));
  const diag = D.findings.map((x) => `<li class="${x.level}"><b>${esc(x.title)}</b> — ${esc(x.text)}</li>`).join('');

  const cumCash = R.months.map((m) => m.cash);
  const labels = R.months.map((m) => 'M' + m.m);
  const chartCash = E.svgLine(['M0', ...labels], [{ name: 'Trésorerie cumulée', color: '#2563eb', values: [R.initialCash, ...cumCash] }], { ...lt, h: 230 });
  const chartYear = E.svgBars(yearsLbl, [
    { name: 'Chiffre d\'affaires', color: '#2563eb', values: R.yearly.map((y) => y.rev) },
    { name: 'Résultat net', color: '#16a34a', values: R.yearly.map((y) => y.net) },
  ], { ...lt, h: 230 });
  const maxC = R.costStructure.reduce((m, c) => Math.max(m, c.value), 1);
  const costBars = R.costStructure.slice(0, 8).map((c) => `<div class="cb"><span>${esc(c.label)}</span><div><i style="width:${(c.value / maxC * 100).toFixed(0)}%"></i></div><b>${f(c.value)}</b></div>`).join('');

  const kpi = (l, v, s) => `<div class="kpi"><small>${l}</small><b>${v}</b>${s ? `<em>${s}</em>` : ''}</div>`;
  const kpis = [
    kpi('Investissement initial', f(R.investmentTotal) + ' ' + cur),
    kpi('Seuil de rentabilité', R.bepMonthly ? f(R.bepMonthly) + ' ' + cur : '—', 'de ventes par mois'),
    kpi('Récupération', R.paybackMonth !== null ? R.paybackMonth + ' mois' : 'non atteinte'),
    kpi('VAN', f(R.npv) + ' ' + cur, 'taux ' + P.assumptions.discountRatePct + ' %'),
    kpi('TRI', R.irr !== null ? R.irr.toFixed(0) + ' %' : '—', 'rendement annuel'),
    kpi('Rentabilité mensuelle dès', R.breakEvenMonth !== null ? 'mois ' + R.breakEvenMonth : 'jamais'),
  ].join('');

  const id = P.identity;
  const identity = [
    ['Activité', id.description], ['Lieu', id.location], ['Forme juridique', id.legalForm],
    ['Démarrage', id.startDate], ['Clientèle visée', id.customers], ['Concurrence', id.competitors], ['Atout / différence', id.advantage],
  ].filter(([, v]) => v).map(([k, v]) => `<tr><th>${k}</th><td>${nl(v)}</td></tr>`).join('');

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Business plan — ${esc(project.name)}</title>
<style>
@page{size:A4;margin:16mm 14mm}
*{box-sizing:border-box}body{font:13px/1.55 "Segoe UI",system-ui,Arial,sans-serif;color:#1e293b;margin:0;background:#eef2f7}
.page{max-width:820px;margin:0 auto;background:#fff;padding:36px 44px}
h1{font-size:30px;margin:0 0 4px;color:#0f2a5e}h2{font-size:17px;color:#0f2a5e;border-bottom:2px solid #2563eb;padding-bottom:4px;margin:30px 0 12px;break-after:avoid}
h3{font-size:14px;margin:16px 0 6px}.cover{border-bottom:4px solid #2563eb;padding-bottom:18px;margin-bottom:8px}
.sub{color:#64748b}.score{display:inline-block;margin-top:10px;padding:6px 14px;border-radius:999px;background:#0f2a5e;color:#fff;font-weight:700}
.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:14px 0}.kpi{border:1px solid #dbe3ef;border-radius:10px;padding:10px 12px;background:#f8fafc}
.kpi small{display:block;color:#64748b;font-size:11px}.kpi b{font-size:17px;color:#0f2a5e}.kpi em{display:block;font-style:normal;font-size:11px;color:#64748b}
table{width:100%;border-collapse:collapse;margin:8px 0;font-size:12px;break-inside:avoid}th,td{padding:5px 8px;border-bottom:1px solid #e2e8f0;text-align:left}
thead th{background:#0f2a5e;color:#fff;font-weight:600}.r{text-align:right}tr.b td{font-weight:600}tr.tot td{background:#eff6ff}
table.kv th{width:28%;background:#f1f5f9;color:#334155}small{color:#64748b}
ul.diag{list-style:none;padding:0;margin:0}ul.diag li{padding:7px 10px;margin:5px 0;border-radius:8px;border-left:4px solid;break-inside:avoid}
li.good{background:#f0fdf4;border-color:#16a34a}li.warn{background:#fffbeb;border-color:#d97706}li.bad{background:#fef2f2;border-color:#dc2626}
.cb{display:grid;grid-template-columns:200px 1fr 110px;gap:8px;align-items:center;margin:3px 0;font-size:12px}.cb div{background:#e2e8f0;border-radius:4px;height:10px}.cb i{display:block;height:100%;background:#2563eb;border-radius:4px}.cb b{text-align:right}
.ai{background:#f5f3ff;border-left:4px solid #7c3aed;padding:10px 14px;border-radius:8px;white-space:pre-wrap}
.note{color:#64748b;font-size:11.5px}.foot{margin-top:30px;border-top:1px solid #cbd5e1;padding-top:8px;color:#94a3b8;font-size:11px;text-align:center}
.bar{position:sticky;top:0;background:#0f2a5e;color:#fff;padding:10px 16px;text-align:center;z-index:5}.bar button{background:#2563eb;color:#fff;border:0;border-radius:8px;padding:8px 18px;font-weight:600;cursor:pointer;font-size:13px}
@media print{body{background:#fff}.page{padding:0;max-width:none}.bar{display:none}h2{break-after:avoid}}
</style></head><body>
<div class="bar">Business plan prêt — <button onclick="window.print()">🖨️ Imprimer / Enregistrer en PDF</button></div>
<div class="page">
<div class="cover"><div class="sub">BUSINESS PLAN — ${esc(today)}${owner ? ' — ' + esc(owner) : ''}</div><h1>${esc(project.icon || '')} ${esc(project.name)}</h1>
<div class="sub">${esc(P.template && E.TEMPLATES[P.template] ? E.TEMPLATES[P.template].label : project.category)} · horizon ${R.years} an(s) · montants en ${esc(cur)}</div>
<div class="score">${D.score}/100 — ${esc(D.verdict)}</div></div>

<h2>1. Résumé exécutif</h2><p>${esc(executiveSummary(project, R, D, cur))}</p><div class="kpis">${kpis}</div>
${aiText ? `<h3>Avis de l'assistant IA</h3><div class="ai">${esc(aiText)}</div>` : ''}
${identity ? `<h2>2. Présentation du projet</h2><table class="kv"><tbody>${identity}</tbody></table>` : ''}
<h2>3. Offre et prévisions de ventes</h2>${offers}
<p class="note">Démarrage à ${P.assumptions.startPct} % du volume, montée en charge sur ${P.assumptions.rampMonths} mois, puis croissance de ${P.assumptions.monthlyGrowthPct} % par mois. ${P.assumptions.creditSalesPct > 0 ? P.assumptions.creditSalesPct + ' % des ventes encaissées avec ' + P.assumptions.collectionDelayMonths + ' mois de retard.' : 'Ventes encaissées comptant.'}</p>
<h2>4. Investissements et financement</h2>${invest}${fin}
${R.fundingGap > 0 ? `<p class="note"><b>⚠ Besoin de financement complémentaire :</b> ${f(R.fundingGap)} ${esc(cur)} (point bas de trésorerie au mois ${R.minCashMonth}).</p>` : ''}
<h2>5. Charges de fonctionnement</h2>${fixed}<p class="note">Frais variables : ${P.variableCostPct} % du chiffre d'affaires. Inflation des charges fixes : ${P.assumptions.inflationPct} %/an.</p>
<h3>Répartition des coûts — année 1</h3>${costBars}
<h2>6. Compte de résultat prévisionnel</h2>${annual}<h3>Chiffre d'affaires et résultat par année</h3>${chartYear}
<h2>7. Seuil de rentabilité et trésorerie</h2>
<p>Le projet atteint son seuil de rentabilité avec <b>${R.bepMonthly ? f(R.bepMonthly) + ' ' + esc(cur) + ' de ventes par mois' : 'un volume non calculable'}</b>.
${R.cruise.safetyPct !== null ? `En année ${R.cruise.year}, la marge de sécurité est de <b>${R.cruise.safetyPct.toFixed(0)} %</b> (baisse de ventes supportable avant la perte).` : ''}
Le résultat mensuel devient positif ${R.breakEvenMonth !== null ? 'au <b>mois ' + R.breakEvenMonth + '</b>' : '<b>jamais</b> sur la période'} ; les bénéfices cumulés rattrapent les pertes de départ ${R.cumBreakEvenMonth !== null ? 'au mois ' + R.cumBreakEvenMonth : 'au-delà de l\'horizon'}.</p>
<h3>Courbe de trésorerie</h3>${chartCash}
<p class="note">Trésorerie de départ après investissements : ${f(R.initialCash)} ${esc(cur)} · point le plus bas : ${f(R.minCash)} ${esc(cur)} (mois ${R.minCashMonth}).</p>
<h2>8. Rentabilité de l'investissement</h2>
${table(['Indicateur', 'Valeur'], [
    { cells: ['Délai de récupération', R.paybackMonth !== null ? R.paybackMonth + ' mois' : 'non atteint'] },
    { cells: ['Retour sur investissement (résultat cumulé / investissement)', R.roiPct !== null ? R.roiPct.toFixed(0) + ' %' : '—'] },
    { cells: ['Valeur actuelle nette (taux ' + P.assumptions.discountRatePct + ' %)', f(R.npv) + ' ' + cur] },
    { cells: ['Taux de rentabilité interne (TRI)', R.irr !== null ? R.irr.toFixed(1) + ' %' : 'non calculable'] },
    { cells: ['Valeur résiduelle des actifs en fin de période', f(R.residual) + ' ' + cur] },
  ])}
<h2>9. Scénarios et sensibilité</h2>${sc}
<p class="note">Pessimiste : ventes -25 %, prix -5 %, coûts d'achat +8 %, charges fixes +5 %. Optimiste : ventes +20 %, prix +3 %, coûts d'achat -3 %.</p>${sensT}
<h2>10. Diagnostic et points d'attention</h2><ul class="diag">${diag}</ul>
<h2>11. Hypothèses et limites</h2>
<p class="note">Ce document est une projection fondée sur les hypothèses saisies par le porteur de projet ; il ne constitue ni une garantie de résultat ni un conseil comptable ou fiscal. Simplifications : impôt calculé sur le résultat positif après report des pertes, payé le mois même ; achats payés comptant ; amortissement linéaire ; TVA non modélisée. Taux d'impôt appliqué : ${P.assumptions.taxRatePct} % (à confirmer avec votre comptable).</p>
<div class="foot">Document généré par NEXORA — gestion multi-entreprises</div>
</div>${autoprint ? '<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),300))</script>' : ''}</body></html>`;
}

function buildCsv(project, R) {
  const q = (v) => (typeof v === 'number' ? String(Math.round(v)) : '"' + String(v).replace(/"/g, '""') + '"');
  const lines = [];
  lines.push(`Business plan;${q(project.name)}`, '');
  lines.push(['Annuel', ...R.yearly.map((y) => 'Année ' + y.year)].join(';'));
  const rows = [['Chiffre d\'affaires', 'rev'], ['Achats', 'cogs'], ['Frais variables', 'variable'], ['Marge brute', 'grossMargin'], ['Charges fixes', 'fixed'], ['EBE', 'ebitda'], ['Amortissements', 'dep'], ['Intérêts', 'interest'], ['Impôts', 'tax'], ['Résultat net', 'net'], ['Trésorerie fin d\'année', 'endCash']];
  for (const [l, k] of rows) lines.push([q(l), ...R.yearly.map((y) => q(y[k]))].join(';'));
  lines.push('', ['Mensuel', 'CA', 'Achats', 'Frais variables', 'Charges fixes', 'Amortissements', 'Intérêts', 'Impôts', 'Résultat net', 'Remb. capital', 'Trésorerie'].join(';'));
  for (const m of R.months) lines.push([q('Mois ' + m.m), ...['rev', 'cogs', 'variable', 'fixed', 'dep', 'interest', 'tax', 'net', 'principal', 'cash'].map((k) => q(m[k]))].join(';'));
  lines.push('', `${q('Investissement total')};${q(R.investmentTotal)}`, `${q('VAN')};${q(R.npv)}`, `${q('Récupération (mois)')};${R.paybackMonth ?? ''}`);
  return '\uFEFF' + lines.join('\r\n');
}


  return { buildReportHtml, buildCsv, executiveSummary };
});
