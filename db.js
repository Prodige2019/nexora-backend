// db.js — Couche de persistance locale de NEXORA (fichier JSON via lowdb).
// Compatible avec les anciens fichiers nexora.json : toute collection
// manquante est créée automatiquement au démarrage (aucune donnée perdue).

const { Low } = require('lowdb');
const { JSONFile } = require('lowdb/node');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.NEXORA_DATA_DIR || path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const BACKUP_DIR = path.join(DATA_DIR, 'backups');

const file = path.join(DATA_DIR, 'nexora.json');
const adapter = new JSONFile(file);

const defaultData = {
  projects: [],       // + monthlyGoal (objectif de CA mensuel)
  transactions: [],   // + cogs (coût d'achat des produits vendus, optionnel)
  stockItems: [],
  stockMovements: [],
  needs: [],
  inventories: [],
  chatMessages: [],
  plans: [],          // { id, projectId, plan, updatedAt, applied }
  ledger: [],         // { id, projectId, direction:'receivable'|'payable', party, phone, label, amount, dueDate, payments:[], createdAt }
  settings: {},       // { countryCode, ownerName }
};

const db = new Low(adapter, defaultData);

async function initDb() {
  await db.read();
  db.data ||= JSON.parse(JSON.stringify(defaultData));
  for (const key of Object.keys(defaultData)) {
    if (!db.data[key]) db.data[key] = JSON.parse(JSON.stringify(defaultData[key]));
  }
  if (!db.data.settings.countryCode) db.data.settings.countryCode = '242';
  await db.write();
  autoBackup();
  setInterval(autoBackup, 6 * 3600 * 1000).unref();
}

// Sauvegarde automatique : une copie par jour, les 14 plus récentes sont gardées.
function autoBackup() {
  try {
    if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const name = `nexora-${new Date().toISOString().slice(0, 10)}.json`;
    const target = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(target) && fs.existsSync(file)) fs.copyFileSync(file, target);
    const all = fs.readdirSync(BACKUP_DIR).filter((f) => /^nexora-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    while (all.length > 14) fs.unlinkSync(path.join(BACKUP_DIR, all.shift()));
  } catch (e) {
    console.warn('Sauvegarde auto impossible :', e.message);
  }
}

function snapshotBeforeRestore() {
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const target = path.join(BACKUP_DIR, `avant-restauration-${Date.now()}.json`);
  if (fs.existsSync(file)) fs.copyFileSync(file, target);
  return target;
}

module.exports = { db, initDb, defaultData, DATA_DIR, BACKUP_DIR, snapshotBeforeRestore };
