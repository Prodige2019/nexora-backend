// utils/finance.js — Calculs financiers partagés par les routes.

/**
 * Calcule les indicateurs financiers d'un projet sur un ensemble de
 * transactions déjà filtrées (par période le cas échéant).
 */
function computeFinancials(transactions) {
  const income = transactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const expense = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + Number(t.amount), 0);

  const grossMargin = income - expense;
  // Marge nette simplifiée : bénéfice net rapporté au revenu (en %)
  const netMarginPct = income > 0 ? (grossMargin / income) * 100 : 0;

  return {
    totalIncome: round2(income),
    totalExpense: round2(expense),
    grossMargin: round2(grossMargin),
    netMarginPct: round2(netMarginPct),
    profit: round2(grossMargin), // ici bénéfice == marge brute (pas de charges fixes séparées dans ce prototype)
  };
}

function computeStockValuation(stockItems) {
  let buyValue = 0;
  let sellValue = 0;
  const lowStock = [];

  for (const item of stockItems) {
    buyValue += Number(item.quantity) * Number(item.buyPrice || 0);
    sellValue += Number(item.quantity) * Number(item.sellPrice || 0);
    if (Number(item.quantity) <= Number(item.alertThreshold || 0)) {
      lowStock.push(item);
    }
  }

  return {
    buyValue: round2(buyValue),
    sellValue: round2(sellValue),
    potentialMargin: round2(sellValue - buyValue),
    lowStock,
  };
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

module.exports = { computeFinancials, computeStockValuation, round2 };
