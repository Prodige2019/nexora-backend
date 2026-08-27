const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const { computeStockValuation } = require('../utils/finance');

const router = express.Router({ mergeParams: true });

// GET /api/projects/:projectId/stock — fiches articles + valorisation
router.get('/', async (req, res) => {
  await db.read();
  const items = db.data.stockItems.filter((s) => s.projectId === req.params.projectId);
  res.json({
    items,
    valuation: computeStockValuation(items),
  });
});

// POST /api/projects/:projectId/stock — créer une fiche article
router.post('/', async (req, res) => {
  const { projectId } = req.params;
  const { name, quantity, alertThreshold, buyPrice, sellPrice, supplier } = req.body;
  if (!name) return res.status(400).json({ error: "Le nom de l'article est requis." });

  await db.read();
  const projectExists = db.data.projects.some((p) => p.id === projectId);
  if (!projectExists) return res.status(404).json({ error: 'Projet introuvable.' });

  const item = {
    id: nanoid(),
    projectId,
    name,
    quantity: Number(quantity || 0),
    alertThreshold: Number(alertThreshold || 0),
    buyPrice: Number(buyPrice || 0),
    sellPrice: Number(sellPrice || 0),
    supplier: supplier || '',
    createdAt: new Date().toISOString(),
  };
  db.data.stockItems.push(item);
  await db.write();
  res.status(201).json(item);
});

// PATCH /api/projects/:projectId/stock/:id — modifier une fiche
router.patch('/:id', async (req, res) => {
  await db.read();
  const item = db.data.stockItems.find((s) => s.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Article introuvable.' });

  Object.assign(item, req.body, { id: item.id, projectId: item.projectId });
  await db.write();
  res.json(item);
});

// DELETE /api/projects/:projectId/stock/:id
router.delete('/:id', async (req, res) => {
  await db.read();
  const before = db.data.stockItems.length;
  db.data.stockItems = db.data.stockItems.filter((s) => s.id !== req.params.id);
  if (db.data.stockItems.length === before) return res.status(404).json({ error: 'Article introuvable.' });
  await db.write();
  res.status(204).end();
});

// POST /api/projects/:projectId/stock/:id/movements — entrée/sortie de stock (traçable, horodaté)
router.post('/:id/movements', async (req, res) => {
  const { type, quantity, reason } = req.body;
  if (!['in', 'out'].includes(type)) {
    return res.status(400).json({ error: "Le type doit être 'in' ou 'out'." });
  }
  if (!quantity || Number(quantity) <= 0) {
    return res.status(400).json({ error: 'La quantité doit être positive.' });
  }

  await db.read();
  const item = db.data.stockItems.find((s) => s.id === req.params.id);
  if (!item) return res.status(404).json({ error: 'Article introuvable.' });

  if (type === 'out' && Number(quantity) > item.quantity) {
    return res.status(400).json({ error: 'Quantité en stock insuffisante.' });
  }

  item.quantity += type === 'in' ? Number(quantity) : -Number(quantity);

  const movement = {
    id: nanoid(),
    projectId: req.params.projectId,
    itemId: item.id,
    type,
    quantity: Number(quantity),
    reason: reason || '',
    date: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  db.data.stockMovements.push(movement);
  await db.write();
  res.status(201).json({ movement, item });
});

// GET /api/projects/:projectId/stock/movements — historique des mouvements
router.get('/movements/all', async (req, res) => {
  await db.read();
  const movements = db.data.stockMovements
    .filter((m) => m.projectId === req.params.projectId)
    .sort((a, b) => new Date(b.date) - new Date(a.date));
  res.json(movements);
});

module.exports = router;
