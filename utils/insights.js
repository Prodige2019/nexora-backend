// utils/insights.js — la logique vit désormais dans shared/nexoraCore.js (partagée avec le mobile).
const C = require('../shared/nexoraCore');
module.exports = { stockForecast: C.stockForecast, ledgerView: C.ledgerView, goalProgress: C.goalProgress, healthScore: C.healthScore, monthlySeries: C.monthlySeries, monthKey: C.monthKey };
