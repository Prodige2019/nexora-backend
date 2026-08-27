require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const { initDb } = require('./db');
const projectsRouter = require('./routes/projects');
const transactionsRouter = require('./routes/transactions');
const stockRouter = require('./routes/stock');
const needsRouter = require('./routes/needs');
const aiRouter = require('./routes/ai');

const app = express();
const PORT = process.env.PORT || 4000;

app.use(cors());
app.use(express.json());

// --- API ---
app.use('/api/projects', projectsRouter);
app.use('/api/projects/:projectId/transactions', transactionsRouter);
app.use('/api/projects/:projectId/stock', stockRouter);
app.use('/api/projects/:projectId/needs', needsRouter);
app.use('/api/projects/:projectId/chat', aiRouter);

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    aiConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    time: new Date().toISOString(),
  });
});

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
