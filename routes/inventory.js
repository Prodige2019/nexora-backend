const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');

const router = express.Router({ mergeParams: true });

const PERIODS = ['monthly', 'quarterly', 'yearly'];

// GET /api/projects/:projectId/inventory — historique des inventaires (plus récent d'abord)
router.get('/', async (req, res) => {
  await db.read();
  const list = db.data.inventories
    .filter((i) => i.projectId === req.params.projectId)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  res.json(list);
});

// GET /api/projects/:projectId/inventory/template — état théorique actuel du stock,
// prêt à être rempli avec les quantités comptées physiquement
router.get('/template', async (req, res) => {
  await db.read();
  const items = db.data.stockItems.filter((s) => s.projectId === req.params.projectId);
  res.json(
    items.map((it) => ({ stockItemId: it.id, itemName: it.name, expectedQty: it.quantity, countedQty: null, diff: null }))
  );
});

// POST /api/projects/:projectId/inventory — enregistrer un comptage
// body: { period: 'monthly'|'quarterly'|'yearly', date, lines: [{stockItemId, itemName, expectedQty, countedQty}], note, applyAdjustments }
router.post('/', async (req, res) => {
  const { projectId } = req.params;
  const { period, date, lines, note, applyAdjustments } = req.body;

  if (!PERIODS.includes(period)) {
    return res.status(400).json({ error: `period doit être l'un de : ${PERIODS.join(', ')}` });
  }
  if (!Array.isArray(lines) || lines.length === 0) {
    return res.status(400).json({ error: 'Au moins une ligne de comptage est requise.' });
  }

  await db.read();
  const projectExists = db.data.projects.some((p) => p.id === projectId);
  if (!projectExists) return res.status(404).json({ error: 'Projet introuvable.' });

  const computedLines = lines.map((l) => ({
    stockItemId: l.stockItemId || null,
    itemName: l.itemName,
    expectedQty: Number(l.expectedQty || 0),
    countedQty: Number(l.countedQty || 0),
    diff: Number(l.countedQty || 0) - Number(l.expectedQty || 0),
  }));

  const entry = {
    id: nanoid(),
    projectId,
    period,
    date: date || new Date().toISOString(),
    lines: computedLines,
    note: note || '',
    createdAt: new Date().toISOString(),
  };
  db.data.inventories.push(entry);

  // Optionnel : aligner les quantités système sur le comptage physique (corrige les écarts)
  if (applyAdjustments) {
    for (const l of computedLines) {
      if (!l.stockItemId) continue;
      const item = db.data.stockItems.find((s) => s.id === l.stockItemId);
      if (item) item.quantity = l.countedQty;
    }
  }

  await db.write();
  res.status(201).json(entry);
});

// DELETE /api/projects/:projectId/inventory/:id
router.delete('/:id', async (req, res) => {
  await db.read();
  const before = db.data.inventories.length;
  db.data.inventories = db.data.inventories.filter((i) => i.id !== req.params.id);
  if (db.data.inventories.length === before) return res.status(404).json({ error: 'Inventaire introuvable.' });
  await db.write();
  res.status(204).end();
});

module.exports = router;
