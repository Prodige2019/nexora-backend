// shared/nexoraCore.js — Logique métier NEXORA partagée (serveur Node ET application mobile).
// Fonctions pures : elles reçoivent les données en paramètre, sans accès disque ni réseau.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./planEngine'));
  else root.NexoraCore = factory(root.NexoraPlan);
})(typeof self !== 'undefined' ? self : this, function (E) {
  'use strict';

  // ---------- Finances ----------
function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function computeFinancials(transactions) {
  const income = transactions.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
  const expense = transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
  const grossMargin = income - expense;
  const netMarginPct = income > 0 ? (grossMargin / income) * 100 : 0;

  // Marge réelle sur les ventes de produits (ventes passées par la caisse : prix de vente - coût d'achat)
  const sold = transactions.filter((t) => t.type === 'income' && t.cogs != null);
  const salesRevenue = sold.reduce((s, t) => s + Number(t.amount), 0);
  const salesCogs = sold.reduce((s, t) => s + Number(t.cogs || 0), 0);

  return {
    totalIncome: round2(income),
    totalExpense: round2(expense),
    grossMargin: round2(grossMargin),
    netMarginPct: round2(netMarginPct),
    profit: round2(grossMargin),
    salesRevenue: round2(salesRevenue),
    salesMargin: round2(salesRevenue - salesCogs),
    salesMarginPct: salesRevenue > 0 ? round2(((salesRevenue - salesCogs) / salesRevenue) * 100) : null,
  };
}

function computeStockValuation(stockItems) {
  let buyValue = 0;
  let sellValue = 0;
  const lowStock = [];
  for (const item of stockItems) {
    buyValue += Number(item.quantity) * Number(item.buyPrice || 0);
    sellValue += Number(item.quantity) * Number(item.sellPrice || 0);
    if (Number(item.quantity) <= Number(item.alertThreshold || 0)) lowStock.push(item);
  }
  return {
    buyValue: round2(buyValue),
    sellValue: round2(sellValue),
    potentialMargin: round2(sellValue - buyValue),
    lowStock,
  };
}


  // ---------- Intelligence locale ----------
const DAY = 86400000;
const monthKey = (d) => new Date(d).toISOString().slice(0, 7);

// --- Stock : consommation moyenne, jours restants, quantité à recommander ---
function stockForecast(items, movements, now = Date.now()) {
  return items.map((it) => {
    const outs = movements.filter((m) => m.itemId === it.id && m.type === 'out');
    const sumSince = (days) => outs.filter((m) => now - new Date(m.date).getTime() <= days * DAY).reduce((s, m) => s + Number(m.quantity), 0);
    let window = 30, total = sumSince(30);
    if (total === 0) { window = 90; total = sumSince(90); }
    const perDay = total / window;
    const daysLeft = perDay > 0 ? Number(it.quantity) / perDay : null;
    const target = perDay * 30 + Number(it.alertThreshold || 0);
    const reorderQty = Math.max(0, Math.ceil(target - Number(it.quantity)));
    const lastOut = outs.map((m) => new Date(m.date).getTime()).sort((a, b) => b - a)[0];
    const dormant = Number(it.quantity) > 0 && (!lastOut || now - lastOut > 60 * DAY) && now - new Date(it.createdAt).getTime() > 60 * DAY;
    let status = 'ok';
    if (Number(it.quantity) <= 0) status = 'rupture';
    else if (daysLeft !== null && daysLeft <= 7) status = 'critique';
    else if (daysLeft !== null && daysLeft <= 15) status = 'attention';
    else if (Number(it.quantity) <= Number(it.alertThreshold || 0)) status = 'attention';
    return {
      itemId: it.id, perDay: Math.round(perDay * 100) / 100, daysLeft: daysLeft === null ? null : Math.round(daysLeft),
      reorderQty, reorderCost: reorderQty * Number(it.buyPrice || 0), status, dormant,
      dormantValue: dormant ? Number(it.quantity) * Number(it.buyPrice || 0) : 0,
    };
  });
}

// --- Crédits & dettes ---
function ledgerView(entries, now = Date.now()) {
  const list = entries.map((e) => {
    const paid = (e.payments || []).reduce((s, p) => s + Number(p.amount), 0);
    const remaining = Math.max(0, Number(e.amount) - paid);
    const due = e.dueDate ? new Date(e.dueDate + 'T23:59:59').getTime() : null;
    let status = remaining <= 0 ? 'settled' : 'open';
    if (status === 'open' && due !== null && due < now) status = 'overdue';
    const daysLate = status === 'overdue' ? Math.floor((now - due) / DAY) : 0;
    return { ...e, paid, remaining, status, daysLate };
  }).sort((a, b) => (a.status === 'settled') - (b.status === 'settled') || String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
  const sum = (dir, pred) => list.filter((e) => e.direction === dir && pred(e)).reduce((s, e) => s + e.remaining, 0);
  return {
    entries: list,
    totals: {
      receivable: sum('receivable', (e) => e.status !== 'settled'),
      payable: sum('payable', (e) => e.status !== 'settled'),
      receivableOverdue: sum('receivable', (e) => e.status === 'overdue'),
      payableOverdue: sum('payable', (e) => e.status === 'overdue'),
      overdueCount: list.filter((e) => e.status === 'overdue').length,
    },
  };
}

// --- Objectif mensuel ---
function goalProgress(project, transactions, now = new Date()) {
  const target = Number(project.monthlyGoal || 0);
  const key = monthKey(now);
  const revenue = transactions.filter((t) => t.type === 'income' && String(t.date).slice(0, 7) === key).reduce((s, t) => s + Number(t.amount), 0);
  const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const projected = (revenue / Math.max(1, now.getDate())) * dim;
  return { target, revenue, projected: Math.round(projected), pct: target > 0 ? Math.round((revenue / target) * 100) : null, projectedPct: target > 0 ? Math.round((projected / target) * 100) : null, daysLeft: dim - now.getDate() };
}

// --- Score de santé (0-100), 100 % explicable ---
function healthScore({ project, transactions, stockItems, forecast, ledger, now = new Date() }) {
  const F = [];
  const fin = computeFinancials(transactions);
  const tNow = now.getTime();

  let pts = 0, note = 'Pas encore de revenus enregistrés.';
  if (fin.totalIncome > 0) {
    const m = fin.netMarginPct;
    pts = m >= 20 ? 25 : m >= 10 ? 20 : m >= 5 ? 14 : m > 0 ? 8 : 0;
    note = `Marge nette ${m.toFixed(0)} %.`;
  }
  F.push({ label: 'Rentabilité', points: pts, max: 25, note });

  const last30 = transactions.filter((t) => tNow - new Date(t.date).getTime() <= 30 * DAY);
  const net30 = last30.reduce((s, t) => s + (t.type === 'income' ? Number(t.amount) : -Number(t.amount)), 0);
  F.push({ label: 'Trésorerie des 30 derniers jours', points: last30.length === 0 ? 5 : net30 > 0 ? 20 : 0, max: 20, note: last30.length === 0 ? 'Aucune opération récente.' : net30 > 0 ? 'Vous encaissez plus que vous ne dépensez.' : 'Vous dépensez plus que vous n\'encaissez.' });

  const bad = forecast.filter((f) => f.status === 'rupture' || f.status === 'critique').length;
  const warn = forecast.filter((f) => f.status === 'attention').length;
  const stockPts = stockItems.length === 0 ? 10 : Math.max(0, 15 - bad * 5 - warn * 2);
  F.push({ label: 'Stock', points: stockPts, max: 15, note: stockItems.length === 0 ? 'Pas de stock suivi.' : bad + warn === 0 ? 'Aucun risque de rupture.' : `${bad} article(s) en risque fort, ${warn} à surveiller.` });

  const od = ledger.totals.overdueCount;
  F.push({ label: 'Crédits & dettes', points: Math.max(0, 15 - od * 5), max: 15, note: od === 0 ? 'Aucun retard.' : `${od} échéance(s) dépassée(s).` });

  const recent = transactions.some((t) => tNow - new Date(t.date).getTime() <= 14 * DAY);
  F.push({ label: 'Régularité de suivi', points: recent ? 15 : 0, max: 15, note: recent ? 'Activité saisie récemment.' : 'Rien saisi depuis plus de 14 jours.' });

  const g = goalProgress(project, transactions, now);
  const gp = g.target > 0 ? Math.min(10, Math.round(((g.projectedPct || 0) / 100) * 10)) : 5;
  F.push({ label: 'Objectif du mois', points: gp, max: 10, note: g.target > 0 ? `Projection : ${g.projectedPct} % de l'objectif.` : 'Aucun objectif défini.' });

  const score = F.reduce((s, f) => s + f.points, 0);
  const label = score >= 80 ? 'Excellente' : score >= 60 ? 'Bonne' : score >= 40 ? 'À surveiller' : 'Fragile';
  return { score, label, factors: F };
}

// Série mensuelle des 6 derniers mois (revenus / dépenses)
function monthlySeries(transactions, now = new Date(), count = 6) {
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const tx = transactions.filter((t) => String(t.date).slice(0, 7) === key);
    out.push({
      key, label: d.toLocaleDateString('fr-FR', { month: 'short' }),
      income: tx.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0),
      expense: tx.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0),
    });
  }
  return out;
}


  // ---------- Assemblage des données d'un projet ----------
  function loadProjectFrom(data, projectId) {
    const project = (data.projects || []).find((p) => p.id === projectId);
    if (!project) return null;
    const pick = (arr) => (arr || []).filter((x) => x.projectId === projectId);
    const transactions = pick(data.transactions), stockItems = pick(data.stockItems), movements = pick(data.stockMovements), needs = pick(data.needs);
    const ledger = ledgerView(pick(data.ledger));
    const forecast = stockForecast(stockItems, movements);
    const planRec = (data.plans || []).find((p) => p.projectId === projectId) || null;
    return { project, transactions, stockItems, movements, needs, ledger, forecast, planRec };
  }
  function summarize(d) {
    const financials = computeFinancials(d.transactions);
    const stock = computeStockValuation(d.stockItems);
    const health = healthScore({ project: d.project, transactions: d.transactions, stockItems: d.stockItems, forecast: d.forecast, ledger: d.ledger });
    const goal = goalProgress(d.project, d.transactions);
    return { financials, stock, health, goal };
  }

  // ---------- Alertes & briefing ----------
const fmtN = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR');

function projectAlerts(d, s) {
  const cur = d.project.currency || 'FCFA';
  const out = [];
  const add = (level, icon, text, tab) => out.push({ level, icon, text, tab, projectId: d.project.id, projectName: d.project.name });

  const ruptures = d.forecast.filter((f) => f.status === 'rupture' || f.status === 'critique');
  for (const f of ruptures.slice(0, 3)) {
    const name = (d.stockItems.find((i) => i.id === f.itemId) || {}).name;
    add('bad', '📦', f.status === 'rupture' ? `${name} : rupture de stock !` : `${name} : plus que ${f.daysLeft} jour(s) de stock au rythme actuel.`, 'stock');
  }
  if (ruptures.length > 3) add('warn', '📦', `${ruptures.length - 3} autre(s) article(s) bientôt en rupture.`, 'stock');

  const L = d.ledger.totals;
  if (L.receivableOverdue > 0) add('bad', '💸', `${fmtN(L.receivableOverdue)} ${cur} de créances clients en retard — pensez à relancer.`, 'ledger');
  if (L.payableOverdue > 0) add('bad', '⏰', `${fmtN(L.payableOverdue)} ${cur} de dettes fournisseurs échues.`, 'ledger');
  const soon = d.ledger.entries.filter((e) => e.direction === 'payable' && e.status === 'open' && e.dueDate && (new Date(e.dueDate) - Date.now()) / 86400000 <= 7);
  if (soon.length) add('warn', '📅', `${soon.length} paiement(s) fournisseur à faire cette semaine (${fmtN(soon.reduce((t, e) => t + e.remaining, 0))} ${cur}).`, 'ledger');

  if (s.goal.target > 0 && s.goal.projectedPct !== null && s.goal.projectedPct < 80 && s.goal.daysLeft > 0 && new Date().getDate() >= 7) {
    add('warn', '🎯', `Objectif du mois : au rythme actuel vous finirez à ${s.goal.projectedPct} % (${fmtN(s.goal.projected)} / ${fmtN(s.goal.target)} ${cur}).`, 'dashboard');
  }
  const last = [...d.transactions].map((t) => t.date).sort().pop();
  if (d.transactions.length > 0 && last && (Date.now() - new Date(last).getTime()) / 86400000 > 14) add('info', '📝', 'Aucune opération saisie depuis plus de 14 jours.', 'finance');
  if (d.needs.filter((n) => n.status === 'to_buy').length) add('info', '🛒', `${d.needs.filter((n) => n.status === 'to_buy').length} achat(s) en attente dans les états de besoin.`, 'needs');
  if (!d.planRec) add('info', '🧭', 'Pas encore de business plan : construisez-le pour connaître votre seuil de rentabilité.', 'plan');
  return out;
}


  function buildBriefingFrom(data) {
    const rank = { bad: 0, warn: 1, info: 2 };
    const items = [], comparison = [];
    const kpi = { balance: 0, monthRevenue: 0, monthExpense: 0, receivable: 0, payable: 0 };
    const key = new Date().toISOString().slice(0, 7);
    for (const p of data.projects.filter((x) => !x.archived)) {
      const d = loadProjectFrom(data, p.id), s = summarize(d);
      items.push(...projectAlerts(d, s));
      const m = d.transactions.filter((t) => String(t.date).slice(0, 7) === key);
      const rev = m.filter((t) => t.type === 'income').reduce((t, x) => t + Number(x.amount), 0);
      const exp = m.filter((t) => t.type === 'expense').reduce((t, x) => t + Number(x.amount), 0);
      kpi.balance += s.financials.profit; kpi.monthRevenue += rev; kpi.monthExpense += exp;
      kpi.receivable += d.ledger.totals.receivable; kpi.payable += d.ledger.totals.payable;
      comparison.push({ id: p.id, name: p.name, icon: p.icon, color: p.color, currency: p.currency, revenue: rev, expense: exp, profit: rev - exp, balance: s.financials.profit, health: s.health.score });
    }
    items.sort((a, b) => rank[a.level] - rank[b.level]);
    return { kpi, items, comparison };
  }

  // ---------- Fiche projet (liste, tableau de bord) ----------
  function projectListItem(data, p) {
    const d = loadProjectFrom(data, p.id);
    const financials = computeFinancials(d.transactions), stock = computeStockValuation(d.stockItems);
    const health = healthScore({ project: p, transactions: d.transactions, stockItems: d.stockItems, forecast: d.forecast, ledger: d.ledger });
    const key = monthKey(new Date());
    const lastActivity = [...d.transactions, ...d.stockItems].map((x) => x.createdAt).sort().pop();
    const monthTx = d.transactions.filter((t) => String(t.date).slice(0, 7) === key);
    return {
      ...p, balance: financials.profit, stockAlerts: stock.lowStock.length, lastActivity: lastActivity || p.createdAt,
      monthRevenue: monthTx.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0),
      monthExpense: monthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0),
      receivable: d.ledger.totals.receivable, payable: d.ledger.totals.payable, healthScore: health.score, hasPlan: Boolean(d.planRec),
    };
  }
  function dashboardOf(data, projectId) {
    const d = loadProjectFrom(data, projectId);
    if (!d) return null;
    const s = summarize(d);
    const nameOf = (id) => (d.stockItems.find((i) => i.id === id) || {}).name || '';
    return {
      project: d.project, financials: s.financials, stock: s.stock, health: s.health, goal: s.goal,
      series: monthlySeries(d.transactions), ledger: d.ledger.totals,
      forecastAlerts: d.forecast.filter((f) => ['rupture', 'critique', 'attention'].includes(f.status))
        .sort((a, b) => (a.daysLeft ?? -1) - (b.daysLeft ?? -1)).slice(0, 5).map((f) => ({ ...f, name: nameOf(f.itemId) })),
      dormantValue: d.forecast.reduce((t, f) => t + f.dormantValue, 0),
      hasPlan: Boolean(d.planRec),
      needsCount: {
        toBuy: d.needs.filter((n) => n.status === 'to_buy').length,
        ordered: d.needs.filter((n) => n.status === 'ordered').length,
        received: d.needs.filter((n) => n.status === 'received').length,
      },
      recentTransactions: [...d.transactions].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5),
    };
  }

  // ---------- Assistant ----------
function buildContextSummary(project, financials, stock, needs, pd, sm, planR) {
  const cur = project.currency;
  const lines = [
    `Projet: ${project.name} (${project.category}), devise ${cur}`,
    `Revenus cumulés: ${financials.totalIncome} ${cur}`,
    `Dépenses cumulées: ${financials.totalExpense} ${cur}`,
    `Marge/bénéfice: ${financials.grossMargin} ${cur} (marge nette ${financials.netMarginPct}%)`,
    `Valeur stock (achat): ${stock.buyValue} ${cur} — (vente): ${stock.sellValue} ${cur}`,
    `Articles en alerte stock bas: ${stock.lowStock.map((i) => i.name).join(', ') || 'aucun'}`,
    `États de besoin en attente: ${needs.filter((n) => n.status !== 'received').length}`,
    `Score de santé: ${sm.health.score}/100 (${sm.health.label})`,
    `Créances clients à encaisser: ${pd.ledger.totals.receivable} ${cur} (dont en retard ${pd.ledger.totals.receivableOverdue}) ; dettes fournisseurs: ${pd.ledger.totals.payable} ${cur}`,
  ];
  if (sm.goal.target > 0) lines.push(`Objectif mensuel: ${sm.goal.target} ${cur}, réalisé ce mois ${sm.goal.revenue}, projection ${sm.goal.projected}`);
  const risky = pd.forecast.filter((f) => f.status !== 'ok').map((f) => { const it = pd.stockItems.find((i) => i.id === f.itemId); return `${it.name} (${f.daysLeft ?? '?'} j restants)`; });
  if (risky.length) lines.push(`Risques de rupture: ${risky.join(', ')}`);
  if (planR) lines.push(`Business plan: investissement ${Math.round(planR.investmentTotal)} ${cur}, résultat net cumulé prévu ${Math.round(planR.totals.net)} ${cur}, seuil de rentabilité ${Math.round(planR.bepMonthly || 0)} ${cur}/mois, récupération ${planR.paybackMonth ?? 'non atteinte'} mois`);
  return lines.join('\n');
}

// Conseiller local : répond à partir des vraies données du projet, sans internet ni clé API.
function localAdvisor(message, project, pd, sm, planR) {
  const q = message.toLowerCase();
  const cur = project.currency, f = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR');
  const fin = sm.financials;
  const has = (...w) => w.some((x) => q.includes(x));
  const out = [];

  if (has('stock', 'rupture', 'réappro', 'reappro', 'commander', 'article')) {
    const risky = pd.forecast.filter((x) => x.status !== 'ok');
    if (!pd.stockItems.length) out.push('Vous n\'avez pas encore d\'articles en stock. Ajoutez-en dans l\'onglet Stock : je pourrai alors prévoir vos ruptures.');
    else if (!risky.length) out.push('Bonne nouvelle : aucun article n\'est menacé de rupture au rythme actuel.');
    else out.push('Articles à surveiller :\n' + risky.map((x) => { const it = pd.stockItems.find((i) => i.id === x.itemId); return `• ${it.name} : ${x.status === 'rupture' ? 'en rupture' : (x.daysLeft ?? '?') + ' jour(s) restant(s)'} — commander ~${x.reorderQty} (≈ ${f(x.reorderCost)} ${cur})`; }).join('\n') + '\nAstuce : le bouton « Générer les achats » de l\'onglet Stock crée ces besoins en un clic.');
    if (sm.stock.dormantValue) out.push(`Attention : ${f(sm.stock.dormantValue)} ${cur} dorment dans des articles non vendus depuis 60 jours.`);
  }
  if (has('crédit', 'credit', 'dette', 'impay', 'créance', 'creance', 'relance', 'client doit', 'devoir')) {
    const L = pd.ledger.totals;
    out.push(`À encaisser : ${f(L.receivable)} ${cur} (dont ${f(L.receivableOverdue)} en retard). À payer : ${f(L.payable)} ${cur}.`);
    const late = pd.ledger.entries.filter((e) => e.status === 'overdue' && e.direction === 'receivable').slice(0, 5);
    if (late.length) out.push('Relancez en priorité :\n' + late.map((e) => `• ${e.party} — ${f(e.remaining)} ${cur} (${e.daysLate} j de retard)`).join('\n'));
  }
  if (has('marge', 'bénéfice', 'benefice', 'rentab', 'gagn', 'profit', 'résultat', 'resultat')) {
    out.push(`Revenus : ${f(fin.totalIncome)} ${cur} · Dépenses : ${f(fin.totalExpense)} ${cur} · Résultat : ${f(fin.profit)} ${cur} (marge nette ${fin.netMarginPct} %).` + (fin.salesMarginPct !== null ? `\nSur vos ventes de produits, la marge réelle est de ${fin.salesMarginPct} %.` : ''));
  }
  if (has('plan', 'seuil', 'investis', 'financ', 'prêt', 'pret', 'banque')) {
    if (!planR) out.push('Vous n\'avez pas encore de business plan. Ouvrez l\'onglet « Business plan » : l\'assistant vous pose les bonnes questions et calcule seuil de rentabilité, trésorerie, VAN et scénarios.');
    else { const sc = E.scenarios(pd.planRec.plan); const D = E.diagnose(planR, sc); out.push(`Business plan : ${D.verdict} (${D.score}/100). Seuil de rentabilité ≈ ${f(planR.bepMonthly)} ${cur}/mois ; récupération ${planR.paybackMonth ?? 'non atteinte'} mois.\n` + D.findings.filter((x) => x.level !== 'good').slice(0, 3).map((x) => '• ' + x.title).join('\n')); }
  }
  if (has('objectif', 'but', 'cible')) {
    const g = sm.goal;
    out.push(g.target > 0 ? `Objectif ${f(g.target)} ${cur} : réalisé ${f(g.revenue)} (${g.pct} %), projection fin de mois ${f(g.projected)} (${g.projectedPct} %).` : 'Aucun objectif mensuel défini : fixez-en un dans l\'onglet Tableau de bord.');
  }
  if (has('priorit', 'faire', 'aujourd', 'conseil', 'quoi', 'santé', 'sante', 'va', 'situation') || !out.length) {
    const al = projectAlerts(pd, sm).slice(0, 5);
    out.push(`Santé du projet : ${sm.health.score}/100 (${sm.health.label}).`);
    out.push(al.length ? 'À traiter en priorité :\n' + al.map((a) => `${a.icon} ${a.text}`).join('\n') : 'Rien d\'urgent : continuez à saisir vos opérations régulièrement.');
  }
  out.push('— Réponse calculée localement à partir de vos données (connectez ANTHROPIC_API_KEY pour des conseils rédigés par l\'IA).');
  return out.join('\n\n');
}


  return {
    round2, computeFinancials, computeStockValuation, stockForecast, ledgerView, goalProgress, healthScore, monthlySeries, monthKey,
    loadProjectFrom, summarize, projectAlerts, buildBriefingFrom, projectListItem, dashboardOf, buildContextSummary, localAdvisor,
  };
});
