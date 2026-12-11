const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const { computeFinancials } = require('../utils/finance');

const router = express.Router({ mergeParams: true });

// GET /api/projects/:projectId/transactions?from=&to=&type=&category=
router.get('/', async (req, res) => {
  await db.read();
  const { projectId } = req.params;
  const { from, to, type, category } = req.query;

  let transactions = db.data.transactions.filter((t) => t.projectId === projectId);
  if (from) transactions = transactions.filter((t) => t.date >= from);
  if (to) transactions = transactions.filter((t) => t.date <= to);
  if (type) transactions = transactions.filter((t) => t.type === type);
  if (category) transactions = transactions.filter((t) => t.category === category);

  transactions.sort((a, b) => new Date(b.date) - new Date(a.date));

  res.json({
    transactions,
    summary: computeFinancials(transactions),
  });
});

// POST /api/projects/:projectId/transactions
router.post('/', async (req, res) => {
  const { projectId } = req.params;
  const { type, label, category, amount, date, cogs } = req.body;

  if (!['income', 'expense'].includes(type)) {
    return res.status(400).json({ error: "Le type doit être 'income' ou 'expense'." });
  }
  if (!label || !amount) {
    return res.status(400).json({ error: 'Le libellé et le montant sont requis.' });
  }

  await db.read();
  const projectExists = db.data.projects.some((p) => p.id === projectId);
  if (!projectExists) return res.status(404).json({ error: 'Projet introuvable.' });

  const transaction = {
    id: nanoid(),
    projectId,
    type,
    label,
    category: category || 'Divers',
    amount: Number(amount),
    ...(cogs !== undefined && cogs !== null && cogs !== '' ? { cogs: Number(cogs) } : {}),
    date: date || new Date().toISOString().slice(0, 10),
    createdAt: new Date().toISOString(),
  };
  db.data.transactions.push(transaction);
  await db.write();
  res.status(201).json(transaction);
});

// DELETE /api/projects/:projectId/transactions/:id
router.delete('/:id', async (req, res) => {
  await db.read();
  const before = db.data.transactions.length;
  db.data.transactions = db.data.transactions.filter((t) => t.id !== req.params.id);
  if (db.data.transactions.length === before) {
    return res.status(404).json({ error: 'Transaction introuvable.' });
  }
  await db.write();
  res.status(204).end();
});

module.exports = router;
