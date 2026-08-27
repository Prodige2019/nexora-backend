// db.js — Couche de persistance locale de NEXORA.
//
// Pour ce prototype, on utilise un stockage fichier JSON via lowdb (embarqué,
// sans serveur, fonctionne offline). En production, cette couche est
// remplaçable par SQLite (better-sqlite3) sans changer l'API des routes :
// c'est exactement la même logique "stockage local first" que réclame le
// cahier des charges — seul le moteur de fichier change.

const { Low } = require('lowdb');
const { JSONFile } = require('lowdb/node');
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const file = path.join(DATA_DIR, 'nexora.json');
const adapter = new JSONFile(file);

const defaultData = {
  projects: [],       // { id, name, category, color, icon, currency, createdAt, archived }
  transactions: [],   // { id, projectId, type: 'expense'|'income', label, category, amount, date, createdAt }
  stockItems: [],      // { id, projectId, name, quantity, alertThreshold, buyPrice, sellPrice, supplier, createdAt }
  stockMovements: [],  // { id, projectId, itemId, type: 'in'|'out', quantity, reason, date, createdAt }
  needs: [],           // { id, projectId, label, estimatedCost, status: 'to_buy'|'ordered'|'received', createdAt }
  chatMessages: [],     // { id, projectId, role: 'user'|'assistant', content, createdAt }
};

const db = new Low(adapter, defaultData);

async function initDb() {
  await db.read();
  db.data ||= defaultData;
  // Ensure all collections exist even if the file predates a new field
  for (const key of Object.keys(defaultData)) {
    if (!db.data[key]) db.data[key] = defaultData[key];
  }
  await db.write();
}

module.exports = { db, initDb };
