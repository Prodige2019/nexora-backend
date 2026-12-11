// utils/finance.js — la logique vit désormais dans shared/nexoraCore.js (partagée avec le mobile).
const C = require('../shared/nexoraCore');
module.exports = { computeFinancials: C.computeFinancials, computeStockValuation: C.computeStockValuation, round2: C.round2 };
