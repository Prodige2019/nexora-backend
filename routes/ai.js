const express = require('express');
const { nanoid } = require('nanoid');
const { db } = require('../db');
const { computeFinancials, computeStockValuation } = require('../utils/finance');

const router = express.Router({ mergeParams: true });

let Anthropic = null;
try {
  Anthropic = require('@anthropic-ai/sdk');
} catch {
  // SDK non disponible — le mode mock prendra le relais
}

const client = process.env.ANTHROPIC_API_KEY && Anthropic
  ? new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  : null;

// GET /api/projects/:projectId/chat — historique de la conversation
router.get('/', async (req, res) => {
  await db.read();
  const messages = db.data.chatMessages
    .filter((c) => c.projectId === req.params.projectId)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  res.json(messages);
});

// POST /api/projects/:projectId/chat — envoyer un message, l'IA répond avec le contexte du projet
router.post('/', async (req, res) => {
  const { projectId } = req.params;
  const { message } = req.body;
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Le message ne peut pas être vide.' });
  }

  await db.read();
  const project = db.data.projects.find((p) => p.id === projectId);
  if (!project) return res.status(404).json({ error: 'Projet introuvable.' });

  const transactions = db.data.transactions.filter((t) => t.projectId === projectId);
  const stockItems = db.data.stockItems.filter((s) => s.projectId === projectId);
  const needs = db.data.needs.filter((n) => n.projectId === projectId);
  const financials = computeFinancials(transactions);
  const stock = computeStockValuation(stockItems);

  const userMsg = {
    id: nanoid(),
    projectId,
    role: 'user',
    content: message,
    createdAt: new Date().toISOString(),
  };
  db.data.chatMessages.push(userMsg);

  const contextSummary = buildContextSummary(project, financials, stock, needs);

  let replyText;
  let mode;

  if (client) {
    try {
      const history = db.data.chatMessages
        .filter((c) => c.projectId === projectId)
        .slice(-12)
        .map((c) => ({ role: c.role, content: c.content }));

      const response = await client.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 700,
        system: `Tu es l'assistant IA intégré au projet "${project.name}" dans l'application NEXORA, ` +
          `un gestionnaire multi-entreprises pour un entrepreneur en Afrique (devise: ${project.currency}). ` +
          `Réponds en français, de façon concrète et actionnable, en t'appuyant sur les données réelles du ` +
          `projet ci-dessous. Tu aides sur : budgets prévisionnels, calcul de marges, plans d'approvisionnement, ` +
          `stratégie marketing simple, analyse de stock.\n\nDonnées actuelles du projet:\n${contextSummary}`,
        messages: history,
      });
      replyText = response.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
      mode = 'live';
    } catch (err) {
      replyText = `⚠️ L'appel au modèle IA a échoué (${err.message}). Voici une réponse de secours basée sur vos données :\n\n${mockReply(message, contextSummary)}`;
      mode = 'fallback';
    }
  } else {
    replyText = mockReply(message, contextSummary);
    mode = 'mock';
  }

  const assistantMsg = {
    id: nanoid(),
    projectId,
    role: 'assistant',
    content: replyText,
    createdAt: new Date().toISOString(),
  };
  db.data.chatMessages.push(assistantMsg);
  await db.write();

  res.status(201).json({ userMessage: userMsg, assistantMessage: assistantMsg, mode });
});

function buildContextSummary(project, financials, stock, needs) {
  return [
    `Projet: ${project.name} (${project.category}), devise ${project.currency}`,
    `Revenus cumulés: ${financials.totalIncome} ${project.currency}`,
    `Dépenses cumulées: ${financials.totalExpense} ${project.currency}`,
    `Marge/bénéfice: ${financials.grossMargin} ${project.currency} (marge nette ${financials.netMarginPct}%)`,
    `Valeur stock (achat): ${stock.buyValue} ${project.currency} — (vente): ${stock.sellValue} ${project.currency}`,
    `Articles en alerte stock bas: ${stock.lowStock.map((i) => i.name).join(', ') || 'aucun'}`,
    `États de besoin en attente: ${needs.filter((n) => n.status !== 'received').length}`,
  ].join('\n');
}

// Réponse de secours simple quand aucune clé API n'est configurée (mode démo/offline).
function mockReply(message, contextSummary) {
  return (
    `[Mode démo — aucune clé ANTHROPIC_API_KEY configurée sur le serveur]\n\n` +
    `Votre question : "${message}"\n\n` +
    `Voici les données actuelles du projet dont je tiendrais compte pour répondre :\n${contextSummary}\n\n` +
    `Pour activer les vraies réponses IA, définissez la variable d'environnement ANTHROPIC_API_KEY ` +
    `côté serveur (voir README) — l'app est déjà câblée pour l'appeler.`
  );
}

module.exports = router;
