require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const { initDb } = require('./db');
const projectsRouter = require('./routes/projects');
const transactionsRouter = require('./routes/transactions');
const stockRouter = require('./routes/stock');
const needsRouter = require('./routes/needs');
const inventoryRouter = require('./routes/inventory');
const aiRouter = require('./routes/ai');
const ledgerRouter = require('./routes/ledger');
const planRouter = require('./routes/plan');
const systemRouter = require('./routes/system');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json({ limit: '60mb' }));

// --- API ---
app.use('/api/projects', projectsRouter);
app.use('/api/projects/:projectId/transactions', transactionsRouter);
app.use('/api/projects/:projectId/stock', stockRouter);
app.use('/api/projects/:projectId/needs', needsRouter);
app.use('/api/projects/:projectId/inventory', inventoryRouter);
app.use('/api/projects/:projectId/chat', aiRouter);
app.use('/api/projects/:projectId/ledger', ledgerRouter);
app.use('/api/projects/:projectId/plan', planRouter);
app.use('/api', systemRouter);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    aiConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    version: '2.0.0',
    time: new Date().toISOString(),
  });
});

// Moteur de calcul partagé (le navigateur l'utilise pour le simulateur "Et si ?")
app.use('/shared', express.static(path.join(__dirname, 'shared')));

// --- Frontend statique (build unique servi par le même serveur) ---
const frontendDist = path.join(__dirname, '..', 'frontend');
app.use(express.static(frontendDist));
app.get('/*splat', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(frontendDist, 'index.html'));
});

initDb().then(() => {
  app.listen(PORT, () => {
    console.log(`✅ NEXORA backend démarré sur http://localhost:${PORT}`);
    console.log(`   IA: ${process.env.ANTHROPIC_API_KEY ? 'connectée (ANTHROPIC_API_KEY détectée)' : 'mode démo (aucune clé API configurée)'}`);
  });
});
