// routes/system.js — Briefing du jour, sauvegarde/restauration, paramètres.
const express = require('express');
const fs = require('fs');
const path = require('path');
const { db, defaultData, BACKUP_DIR, snapshotBeforeRestore } = require('../db');
const { buildBriefing } = require('../utils/briefing');

const router = express.Router();

let Anthropic = null;
try { Anthropic = require('@anthropic-ai/sdk'); } catch { /* mode local */ }

// POST /api/ai/ask — IA « sans état » pour l'application mobile (qui garde ses données sur le téléphone) :
// le mobile envoie le contexte déjà calculé, le serveur ne fait que relayer vers le modèle.
router.post('/ai/ask', async (req, res) => {
  const { projectName, currency, context, history, message } = req.body || {};
  if (!message || !String(message).trim()) return res.status(400).json({ error: 'Message vide.' });
  if (!process.env.ANTHROPIC_API_KEY || !Anthropic) return res.json({ mode: 'none' });
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const msgs = (Array.isArray(history) ? history : []).slice(-10)
      .filter((m) => m && ['user', 'assistant'].includes(m.role) && m.content)
      .map((m) => ({ role: m.role, content: String(m.content).slice(0, 4000) }));
    msgs.push({ role: 'user', content: String(message).slice(0, 4000) });
    const r = await client.messages.create({
      model: 'claude-sonnet-4-6', max_tokens: 700,
      system: `Tu es l'assistant IA intégré au projet "${String(projectName || '').slice(0, 80)}" dans l'application NEXORA, ` +
        `un gestionnaire multi-entreprises pour un entrepreneur en Afrique (devise: ${String(currency || 'FCFA').slice(0, 8)}). ` +
        `Réponds en français, de façon concrète et actionnable, en t'appuyant sur les données réelles du projet ci-dessous.\n\nDonnées actuelles du projet:\n${String(context || '').slice(0, 6000)}`,
      messages: msgs,
    });
    res.json({ mode: 'live', text: r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n') });
  } catch (err) {
    res.json({ mode: 'error', error: err.message });
  }
});

router.get('/briefing', async (req, res) => {
  await db.read();
  res.json(buildBriefing(db));
});

router.get('/settings', async (req, res) => {
  await db.read();
  res.json(db.data.settings);
});
router.put('/settings', async (req, res) => {
  await db.read();
  const { countryCode, ownerName } = req.body || {};
  if (countryCode !== undefined) db.data.settings.countryCode = String(countryCode).replace(/\D/g, '') || '242';
  if (ownerName !== undefined) db.data.settings.ownerName = String(ownerName).slice(0, 80);
  await db.write();
  res.json(db.data.settings);
});

// Export complet (téléchargement)
router.get('/backup', async (req, res) => {
  await db.read();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="nexora-sauvegarde-${stamp}.json"`);
  res.send(JSON.stringify(db.data, null, 2));
});

// Liste des sauvegardes automatiques
router.get('/backup/auto', (req, res) => {
  try {
    const files = fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).sort().reverse() : [];
    res.json(files.slice(0, 14).map((f) => ({ name: f, size: fs.statSync(path.join(BACKUP_DIR, f)).size })));
  } catch { res.json([]); }
});

// Restauration : remplace toutes les données (après avoir gardé une copie de l'état actuel)
router.post('/backup/restore', async (req, res) => {
  const data = req.body;
  if (!data || typeof data !== 'object' || !Array.isArray(data.projects)) {
    return res.status(400).json({ error: 'Fichier invalide : ce n\'est pas une sauvegarde NEXORA.' });
  }
  await db.read();
  const safety = snapshotBeforeRestore();
  const next = {};
  for (const k of Object.keys(defaultData)) next[k] = data[k] !== undefined ? data[k] : JSON.parse(JSON.stringify(defaultData[k]));
  for (const k of Object.keys(defaultData)) {
    if (Array.isArray(defaultData[k]) && !Array.isArray(next[k])) return res.status(400).json({ error: `Fichier invalide (champ « ${k} »).` });
  }
  db.data = next;
  if (!db.data.settings.countryCode) db.data.settings.countryCode = '242';
  await db.write();
  res.json({ ok: true, projects: db.data.projects.length, safetyCopy: path.basename(safety) });
});

module.exports = router;
