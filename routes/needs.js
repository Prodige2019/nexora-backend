const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');

const router = express.Router({ mergeParams: true });

// GET /api/projects/:projectId/needs
router.get('/', async (req, res) => {
  await db.read();
  const needs = db.data.needs
    .filter((n) => n.projectId === req.params.projectId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(needs);
});

// POST /api/projects/:projectId/needs
router.post('/', async (req, res) => {
  const { projectId } = req.params;
  const { label, estimatedCost, status } = req.body;
  if (!label) return res.status(400).json({ error: 'Le libellé est requis.' });

  await db.read();
  const need = {
    id: nanoid(),
    projectId,
    label,
    estimatedCost: Number(estimatedCost || 0),
    status: status || 'to_buy',
    createdAt: new Date().toISOString(),
  };
  db.data.needs.push(need);
  await db.write();
  res.status(201).json(need);
});

// PATCH /api/projects/:projectId/needs/:id — changer de statut (à acheter / commandé / reçu)
router.patch('/:id', async (req, res) => {
  await db.read();
  const need = db.data.needs.find((n) => n.id === req.params.id);
  if (!need) return res.status(404).json({ error: 'Élément introuvable.' });

  Object.assign(need, req.body, { id: need.id, projectId: need.projectId });
  await db.write();
  res.json(need);
});

// DELETE /api/projects/:projectId/needs/:id
router.delete('/:id', async (req, res) => {
  await db.read();
  const before = db.data.needs.length;
  db.data.needs = db.data.needs.filter((n) => n.id !== req.params.id);
  if (db.data.needs.length === before) return res.status(404).json({ error: 'Élément introuvable.' });
  await db.write();
  res.status(204).end();
});

module.exports = router;
