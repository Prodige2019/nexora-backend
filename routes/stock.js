const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const { computeStockValuation } = require('../utils/finance');
const { stockForecast } = require('../utils/insights');

const router = express.Router({ mergeParams: true });

// GET /api/projects/:projectId/stock — fiches articles + valorisation
router.get('/', async (req, res) => {
  await db.read();
  const items = db.data.stockItems.filter((s) => s.projectId === req.params.projectId);
  const movements = db.data.stockMovements.filter((m) => m.projectId === req.params.projectId);
  const forecast = stockForecast(items, movements);
  const byId = Object.fromEntries(forecast.map((f) => [f.itemId, f]));
  res.json({
    items: items.map((i) => ({ ...i, forecast: byId[i.id] })),
    valuation: { ...computeStockValuation(items), dormantValue: forecast.reduce((t, f) => t + f.dormantValue, 0) },
    restockCost: forecast.filter((f) => f.reorderQty > 0 && f.status !== 'ok').reduce((t, f) => t + f.reorderCost, 0),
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

  const body = { ...req.body };
  for (const k of ['quantity', 'alertThreshold', 'buyPrice', 'sellPrice']) if (body[k] !== undefined) body[k] = Number(body[k]) || 0;
  Object.assign(item, body, { id: item.id, projectId: item.projectId });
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


// POST /api/projects/:projectId/stock/:id/sale — VENTE RAPIDE : sortie de stock + encaissement + marge réelle,
// ou vente à crédit (crée automatiquement une créance client dans "Crédits & dettes").
router.post('/:id/sale', async (req, res) => {
  const { projectId } = req.params;
  const qty = Number(req.body.quantity);
  const unitPrice = Number(req.body.unitPrice);
  const { customer, phone, dueDate } = req.body;
  const paid = req.body.paid !== false;
  if (!(qty > 0)) return res.status(400).json({ error: 'La quantité doit être positive.' });
  if (!(unitPrice >= 0)) return res.status(400).json({ error: 'Le prix de vente est invalide.' });
  if (!paid && !(customer && String(customer).trim())) return res.status(400).json({ error: 'Indiquez le nom du client pour une vente à crédit.' });

  await db.read();
  const item = db.data.stockItems.find((s) => s.id === req.params.id && s.projectId === projectId);
  if (!item) return res.status(404).json({ error: 'Article introuvable.' });
  if (qty > item.quantity) return res.status(400).json({ error: `Stock insuffisant : il reste ${item.quantity}.` });

  const now = new Date().toISOString();
  const total = Math.round(qty * unitPrice * 100) / 100;
  const cogs = Math.round(qty * Number(item.buyPrice || 0) * 100) / 100;

  item.quantity -= qty;
  const movement = {
    id: nanoid(), projectId, itemId: item.id, type: 'out', quantity: qty,
    reason: paid ? 'Vente' : `Vente à crédit — ${String(customer).trim()}`, date: now, createdAt: now,
  };
  db.data.stockMovements.push(movement);

  let transaction = null, ledgerEntry = null;
  if (paid) {
    transaction = {
      id: nanoid(), projectId, type: 'income', label: `Vente ${qty} × ${item.name}`, category: 'Ventes',
      amount: total, cogs, itemId: item.id, date: now.slice(0, 10), createdAt: now,
    };
    db.data.transactions.push(transaction);
  } else {
    ledgerEntry = {
      id: nanoid(), projectId, direction: 'receivable', party: String(customer).trim(), phone: phone || '',
      label: `${qty} × ${item.name}`, amount: total, cogs, itemId: item.id,
      dueDate: dueDate || '', payments: [], createdAt: now,
    };
    db.data.ledger.push(ledgerEntry);
  }
  await db.write();
  res.status(201).json({ item, movement, transaction, ledgerEntry, total, margin: total - cogs });
});

// POST /api/projects/:projectId/stock/restock-needs — crée automatiquement l'état de besoin de réapprovisionnement
router.post('/restock-needs', async (req, res) => {
  const { projectId } = req.params;
  await db.read();
  const items = db.data.stockItems.filter((s) => s.projectId === projectId);
  const movements = db.data.stockMovements.filter((m) => m.projectId === projectId);
  const forecast = stockForecast(items, movements);
  let created = 0, skipped = 0, total = 0;
  for (const f of forecast) {
    if (f.status === 'ok' || f.reorderQty <= 0) continue;
    const item = items.find((i) => i.id === f.itemId);
    const label = `Réapprovisionner : ${f.reorderQty} × ${item.name}`;
    const open = db.data.needs.some((n) => n.projectId === projectId && n.itemId === item.id && n.status !== 'received' && n.auto === 'restock');
    if (open) { skipped++; continue; }
    db.data.needs.push({
      id: nanoid(), projectId, label, estimatedCost: f.reorderCost, status: 'to_buy',
      itemId: item.id, auto: 'restock', createdAt: new Date().toISOString(),
    });
    created++; total += f.reorderCost;
  }
  await db.write();
  res.status(201).json({ created, skipped, total });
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
