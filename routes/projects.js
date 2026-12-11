const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const C = require('../shared/nexoraCore');

const router = express.Router();

// GET /api/projects — liste des projets avec indicateurs clés
router.get('/', async (req, res) => {
  await db.read();
  const projects = db.data.projects
    .filter((p) => (req.query.includeArchived === 'true' ? true : !p.archived))
    .map((p) => C.projectListItem(db.data, p));
  res.json(projects);
});

// POST /api/projects
router.post('/', async (req, res) => {
  const { name, category, color, icon, currency, template } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Le nom du projet est requis.' });

  await db.read();
  const project = {
    id: nanoid(),
    name: name.trim(),
    category: category || 'Général',
    color: color || '#2E6BE6',
    icon: icon || '🏢',
    currency: currency || 'FCFA',
    template: template || 'autre',
    monthlyGoal: 0,
    createdAt: new Date().toISOString(),
    archived: false,
  };
  db.data.projects.push(project);
  await db.write();
  res.status(201).json(project);
});

router.get('/:id', async (req, res) => {
  await db.read();
  const project = db.data.projects.find((p) => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });
  res.json(project);
});

router.patch('/:id', async (req, res) => {
  await db.read();
  const project = db.data.projects.find((p) => p.id === req.params.id);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });

  const { name, category, color, icon, currency, archived, monthlyGoal, template } = req.body;
  if (name !== undefined) project.name = name;
  if (category !== undefined) project.category = category;
  if (color !== undefined) project.color = color;
  if (icon !== undefined) project.icon = icon;
  if (currency !== undefined) project.currency = currency;
  if (archived !== undefined) project.archived = archived;
  if (template !== undefined) project.template = template;
  if (monthlyGoal !== undefined) project.monthlyGoal = Math.max(0, Number(monthlyGoal) || 0);

  await db.write();
  res.json(project);
});

router.delete('/:id', async (req, res) => {
  await db.read();
  const id = req.params.id;
  if (!db.data.projects.some((p) => p.id === id)) return res.status(404).json({ error: 'Projet introuvable.' });
  db.data.projects = db.data.projects.filter((p) => p.id !== id);
  for (const k of ['transactions', 'stockItems', 'stockMovements', 'needs', 'chatMessages', 'inventories', 'plans', 'ledger']) {
    db.data[k] = db.data[k].filter((x) => x.projectId !== id);
  }
  await db.write();
  res.status(204).end();
});

// GET /api/projects/:id/dashboard
router.get('/:id/dashboard', async (req, res) => {
  await db.read();
  const out = C.dashboardOf(db.data, req.params.id);
  if (!out) return res.status(404).json({ error: 'Projet introuvable.' });
  res.json(out);
});

module.exports = router;
