const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const { computeFinancials, computeStockValuation } = require('../utils/finance');

const router = express.Router();

// GET /api/projects — liste tous les projets avec indicateurs clés (vue d'ensemble globale)
router.get('/', async (req, res) => {
  await db.read();
  const projects = db.data.projects
    .filter((p) => (req.query.includeArchived === 'true' ? true : !p.archived))
    .map((p) => {
      const transactions = db.data.transactions.filter((t) => t.projectId === p.id);
      const stockItems = db.data.stockItems.filter((s) => s.projectId === p.id);
      const financials = computeFinancials(transactions);
      const stock = computeStockValuation(stockItems);
      const lastActivity = [...transactions, ...stockItems]
        .map((x) => x.createdAt)
        .sort()
        .pop();

      return {
        ...p,
        balance: financials.profit,
        stockAlerts: stock.lowStock.length,
        lastActivity: lastActivity || p.createdAt,
      };
    });
  res.json(projects);
});

// POST /api/projects — créer un projet
router.post('/', async (req, res) => {
  const { name, category, color, icon, currency } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Le nom du projet est requis.' });

  await db.read();
  const project = {
    id: nanoid(),
    name: name.trim(),
    category: category || 'Général',
    color: color || '#2E6BE6',
    icon: icon || '🏢',
    currency: currency || 'FCFA',
    createdAt: new Date().toISOString(),
    archived: false,
  };
  db.data.projects.push(project);
  await db.write();
  res.status(201).json(project);
});

// GET /api/projects/:id — détail d'un projet
router.get('/:id', async (req, res) => {
  await db.read();
  const project = db.data.projects.find((p) => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });
  res.json(project);
});

// PATCH /api/projects/:id — renommer / modifier / archiver
router.patch('/:id', async (req, res) => {
  await db.read();
  const project = db.data.projects.find((p) => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });

  const { name, category, color, icon, currency, archived } = req.body;
  if (name !== undefined) project.name = name;
  if (category !== undefined) project.category = category;
  if (color !== undefined) project.color = color;
  if (icon !== undefined) project.icon = icon;
  if (currency !== undefined) project.currency = currency;
  if (archived !== undefined) project.archived = archived;

  await db.write();
  res.json(project);
});

// DELETE /api/projects/:id — supprimer un projet (et ses données liées)
router.delete('/:id', async (req, res) => {
  await db.read();
  const exists = db.data.projects.some((p) => p.id === req.params.id);
  if (!exists) return res.status(404).json({ error: 'Projet introuvable.' });

  db.data.projects = db.data.projects.filter((p) => p.id !== req.params.id);
  db.data.transactions = db.data.transactions.filter((t) => t.projectId !== req.params.id);
  db.data.stockItems = db.data.stockItems.filter((s) => s.projectId !== req.params.id);
  db.data.stockMovements = db.data.stockMovements.filter((m) => m.projectId !== req.params.id);
  db.data.needs = db.data.needs.filter((n) => n.projectId !== req.params.id);
  db.data.chatMessages = db.data.chatMessages.filter((c) => c.projectId !== req.params.id);

  await db.write();
  res.status(204).end();
});

// GET /api/projects/:id/dashboard — tableau de bord dédié au projet
router.get('/:id/dashboard', async (req, res) => {
  await db.read();
  const project = db.data.projects.find((p) => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });

  const transactions = db.data.transactions.filter((t) => t.projectId === project.id);
  const stockItems = db.data.stockItems.filter((s) => s.projectId === project.id);
  const needs = db.data.needs.filter((n) => n.projectId === project.id);

  res.json({
    project,
    financials: computeFinancials(transactions),
    stock: computeStockValuation(stockItems),
    needsCount: {
      toBuy: needs.filter((n) => n.status === 'to_buy').length,
      ordered: needs.filter((n) => n.status === 'ordered').length,
      received: needs.filter((n) => n.status === 'received').length,
    },
    recentTransactions: transactions
      .sort((a, b) => new Date(b.date) - new Date(a.date))
      .slice(0, 5),
  });
});

module.exports = router;
