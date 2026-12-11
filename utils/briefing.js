// utils/briefing.js — Alertes et priorités du jour (la logique est dans nexoraCore).
const C = require('../shared/nexoraCore');
module.exports = { buildBriefing: (db) => C.buildBriefingFrom(db.data), projectAlerts: C.projectAlerts };
