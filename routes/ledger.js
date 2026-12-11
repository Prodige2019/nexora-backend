const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const { ledgerView } = require('../utils/insights');

const router = express.Router({ mergeParams: true });

// GET /api/projects/:projectId/ledger — crédits clients (à encaisser) et dettes fournisseurs (à payer)
router.get('/', async (req, res) => {
  await db.read();
  const entries = db.data.ledger.filter((l) => l.projectId === req.params.projectId);
  res.json({ ...ledgerView(entries), countryCode: db.data.settings.countryCode || '242', ownerName: db.data.settings.ownerName || '' });
});

// POST — nouvelle créance ou dette
router.post('/', async (req, res) => {
  const { projectId } = req.params;
  const { direction, party, phone, label, amount, dueDate } = req.body;
  if (!['receivable', 'payable'].includes(direction)) return res.status(400).json({ error: "Le type doit être 'receivable' ou 'payable'." });
  if (!party || !String(party).trim()) return res.status(400).json({ error: 'Le nom du client / fournisseur est requis.' });
  if (!(Number(amount) > 0)) return res.status(400).json({ error: 'Le montant doit être positif.' });
  await db.read();
  if (!db.data.projects.some((p) => p.id === projectId)) return res.status(404).json({ error: 'Projet introuvable.' });
  const entry = {
    id: nanoid(), projectId, direction, party: String(party).trim(), phone: phone || '', label: label || '',
    amount: Number(amount), dueDate: dueDate || '', payments: [], createdAt: new Date().toISOString(),
  };
  db.data.ledger.push(entry);
  await db.write();
  res.status(201).json(entry);
});

// POST /:id/payments — enregistrer un paiement (encaissement ou règlement). Crée la transaction de trésorerie.
router.post('/:id/payments', async (req, res) => {
  await db.read();
  const entry = db.data.ledger.find((l) => l.id === req.params.id && l.projectId === req.params.projectId);
  if (!entry) return res.status(404).json({ error: 'Ligne introuvable.' });
  const paidSoFar = entry.payments.reduce((s, p) => s + p.amount, 0);
  const remaining = entry.amount - paidSoFar;
  const amount = Number(req.body.amount);
  if (!(amount > 0)) return res.status(400).json({ error: 'Le montant doit être positif.' });
  if (amount > remaining + 0.001) return res.status(400).json({ error: `Le montant dépasse le reste dû (${remaining}).` });

  const date = req.body.date || new Date().toISOString().slice(0, 10);
  const isIn = entry.direction === 'receivable';
  const tx = {
    id: nanoid(), projectId: entry.projectId, type: isIn ? 'income' : 'expense',
    label: `${isIn ? 'Encaissement' : 'Règlement'} — ${entry.party}${entry.label ? ' (' + entry.label + ')' : ''}`,
    category: isIn ? 'Ventes' : 'Fournisseurs', amount, date, createdAt: new Date().toISOString(),
  };
  if (isIn && entry.cogs != null) tx.cogs = Math.round((entry.cogs * amount / entry.amount) * 100) / 100;
  db.data.transactions.push(tx);
  entry.payments.push({ id: nanoid(), amount, date, transactionId: tx.id });
  await db.write();
  res.status(201).json({ entry, transaction: tx });
});

router.delete('/:id', async (req, res) => {
  await db.read();
  const before = db.data.ledger.length;
  db.data.ledger = db.data.ledger.filter((l) => !(l.id === req.params.id && l.projectId === req.params.projectId));
  if (db.data.ledger.length === before) return res.status(404).json({ error: 'Ligne introuvable.' });
  await db.write();
  res.status(204).end();
});

module.exports = router;
