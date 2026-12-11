// shared/planEngine.js — Moteur de business plan NEXORA.
// Même fichier utilisé par le serveur (Node) ET par l'interface (navigateur) :
// les calculs du simulateur "Et si ?" sont donc identiques à ceux du rapport.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NexoraPlan = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const uid = () => 'x' + Math.random().toString(36).slice(2, 9);
  const r0 = (n) => Math.round(n);

  function fmt(n, cur) {
    const s = Math.round(num(n)).toLocaleString('fr-FR');
    return cur ? s + ' ' + cur : s;
  }
  function fmtShort(n) {
    const a = Math.abs(n), s = n < 0 ? '-' : '';
    if (a >= 1e9) return s + (a / 1e9).toFixed(1).replace('.0', '') + ' Md';
    if (a >= 1e6) return s + (a / 1e6).toFixed(1).replace('.0', '') + ' M';
    if (a >= 1e3) return s + Math.round(a / 1e3) + ' k';
    return s + Math.round(a);
  }

  // ------------------------------------------------------------------
  // Modèles d'activité : ils pilotent les QUESTIONS posées à l'utilisateur.
  // Les montants restent à 0 : c'est à l'utilisateur de les renseigner.
  // ------------------------------------------------------------------
  const COMMON_FIXED = [
    'Loyer du local / terrain', 'Salaires du personnel', 'Rémunération du dirigeant',
    'Électricité & eau', 'Transport & livraison', 'Téléphone & internet',
    'Assurance, taxes & patente', 'Marketing & communication', 'Entretien & divers',
  ];
  const TEMPLATES = {
    commerce: {
      label: 'Commerce / quincaillerie / boutique', icon: '🏪',
      offerHint: 'Vos familles de produits (ex : ciment, peinture, outillage…)',
      offers: [{ name: 'Produit principal', unit: 'unité' }],
      investments: [
        ['Stock initial de marchandises', 0], ['Aménagement du local & rayonnages', 5],
        ['Équipement (caisse, balance, ordinateur)', 5], ['Caution / loyers d\'avance', 0],
        ['Frais de création & licences', 3], ['Communication de lancement', 1],
      ],
      fixed: COMMON_FIXED, variablePct: 2,
    },
    agri: {
      label: 'Agriculture / élevage', icon: '🚜',
      offerHint: 'Ce que vous vendez (ex : œufs, poulets, manioc, porcs…)',
      offers: [{ name: 'Production principale', unit: 'kg' }],
      investments: [
        ['Terrain / bail', 0], ['Bâtiments & clôture', 10], ['Matériel & outils', 5],
        ['Animaux reproducteurs / semences initiales', 0], ['Forage, irrigation, énergie', 8],
        ['Frais de création', 3],
      ],
      fixed: ['Main-d\'œuvre', 'Rémunération du dirigeant', 'Eau & énergie', 'Alimentation / intrants (fixes)',
        'Soins vétérinaires / phytosanitaires', 'Transport', 'Assurance & taxes', 'Entretien & divers'],
      variablePct: 3,
    },
    garage: {
      label: 'Garage / mécanique / atelier', icon: '🔩',
      offerHint: 'Vos prestations et pièces (ex : vidange, freinage, diagnostic…)',
      offers: [{ name: 'Prestation principale', unit: 'intervention' }],
      investments: [
        ['Outillage & équipements (pont, compresseur…)', 7], ['Stock initial de pièces', 0],
        ['Aménagement de l\'atelier', 5], ['Caution / loyers d\'avance', 0],
        ['Frais de création & licences', 3], ['Communication de lancement', 1],
      ],
      fixed: COMMON_FIXED, variablePct: 2,
    },
    resto: {
      label: 'Restauration / buvette', icon: '🍽️',
      offerHint: 'Plats, boissons, formules (ex : plat du jour, boisson, menu)',
      offers: [{ name: 'Plat / formule principale', unit: 'couvert' }],
      investments: [
        ['Cuisine & équipements', 5], ['Mobilier & décoration', 5], ['Stock initial', 0],
        ['Caution / loyers d\'avance', 0], ['Frais de création & licences', 3], ['Communication de lancement', 1],
      ],
      fixed: ['Loyer', 'Salaires du personnel', 'Rémunération du dirigeant', 'Gaz, électricité & eau',
        'Transport & approvisionnement', 'Téléphone & internet', 'Assurance & taxes', 'Marketing', 'Entretien & divers'],
      variablePct: 3,
    },
    transfo: {
      label: 'Transformation / menuiserie / bois', icon: '🪵',
      offerHint: 'Vos produits finis (ex : planches, meubles, portes…)',
      offers: [{ name: 'Produit fini principal', unit: 'pièce' }],
      investments: [
        ['Machines & équipements', 8], ['Atelier / hangar', 10], ['Stock initial de matière première', 0],
        ['Véhicule / transport', 5], ['Frais de création & licences', 3],
      ],
      fixed: COMMON_FIXED, variablePct: 2,
    },
    services: {
      label: 'Services / prestations', icon: '🛠️',
      offerHint: 'Vos prestations (ex : consulting, coiffure, formation…)',
      offers: [{ name: 'Prestation principale', unit: 'prestation' }],
      investments: [
        ['Équipement & matériel', 4], ['Aménagement du lieu', 5], ['Frais de création & licences', 3],
        ['Communication de lancement', 1],
      ],
      fixed: COMMON_FIXED, variablePct: 1,
    },
    transport: {
      label: 'Transport / logistique', icon: '🚗',
      offerHint: 'Vos courses ou services (ex : course urbaine, livraison)',
      offers: [{ name: 'Course / livraison', unit: 'course' }],
      investments: [
        ['Achat de véhicule(s)', 5], ['Aménagement / équipements', 5], ['Frais de création & licences', 3],
        ['Dépôt de garantie', 0],
      ],
      fixed: ['Salaires chauffeurs', 'Rémunération du dirigeant', 'Assurance véhicules', 'Entretien & pneus',
        'Parking / bureau', 'Téléphone & internet', 'Taxes & vignettes'],
      variablePct: 0,
      varNote: 'Carburant : mettez-le en coût unitaire par course.',
    },
    autre: {
      label: 'Autre activité', icon: '🏢',
      offerHint: 'Ce que vous vendez',
      offers: [{ name: 'Offre principale', unit: 'unité' }],
      investments: [['Équipement', 5], ['Aménagement', 5], ['Stock initial', 0], ['Frais de création', 3]],
      fixed: COMMON_FIXED, variablePct: 2,
    },
  };

  function defaultPlan(templateId, projectName) {
    const t = TEMPLATES[templateId] || TEMPLATES.autre;
    const today = new Date();
    const start = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0');
    return normalizePlan({
      template: TEMPLATES[templateId] ? templateId : 'autre',
      identity: { startDate: start, horizonYears: 3, legalForm: 'Entreprise individuelle' },
      offers: t.offers.map((o) => ({ name: o.name, unit: o.unit, price: 0, unitCost: 0, monthlyVolume: 0 })),
      investments: t.investments.map(([label, life]) => ({ label, amount: 0, lifespanYears: life })),
      fixedCosts: t.fixed.map((label) => ({ label, monthly: 0 })),
      variableCostPct: t.variablePct,
      financing: { ownFunds: 0, grant: 0, loans: [] },
      assumptions: {},
      _name: projectName,
    });
  }

  function normalizePlan(raw) {
    const p = raw || {};
    const id = p.identity || {};
    const a = p.assumptions || {};
    const f = p.financing || {};
    const season = Array.isArray(a.seasonality) && a.seasonality.length === 12
      ? a.seasonality.map((v) => Math.max(0, num(v, 1))) : null;
    let seasonN = null;
    if (season) {
      const mean = season.reduce((s, v) => s + v, 0) / 12;
      seasonN = mean > 0 ? season.map((v) => v / mean) : null;
    }
    const startDate = /^\d{4}-\d{2}$/.test(id.startDate || '') ? id.startDate : new Date().toISOString().slice(0, 7);
    return {
      version: 1,
      template: p.template || 'autre',
      identity: {
        description: String(id.description || ''), location: String(id.location || ''),
        legalForm: String(id.legalForm || ''), startDate,
        horizonYears: clamp(Math.round(num(id.horizonYears, 3)), 1, 5),
        customers: String(id.customers || ''), competitors: String(id.competitors || ''),
        advantage: String(id.advantage || ''),
      },
      offers: (p.offers || []).map((o) => ({
        id: o.id || uid(), name: String(o.name || 'Offre'), unit: String(o.unit || 'unité'),
        price: Math.max(0, num(o.price)), unitCost: Math.max(0, num(o.unitCost)),
        monthlyVolume: Math.max(0, num(o.monthlyVolume)),
      })),
      investments: (p.investments || []).map((i) => ({
        id: i.id || uid(), label: String(i.label || 'Investissement'),
        amount: Math.max(0, num(i.amount)), lifespanYears: clamp(num(i.lifespanYears), 0, 40),
      })),
      fixedCosts: (p.fixedCosts || []).map((c) => ({
        id: c.id || uid(), label: String(c.label || 'Charge'), monthly: Math.max(0, num(c.monthly)),
      })),
      variableCostPct: clamp(num(p.variableCostPct), 0, 90),
      financing: {
        ownFunds: Math.max(0, num(f.ownFunds)), grant: Math.max(0, num(f.grant)),
        loans: (f.loans || []).map((l) => ({
          id: l.id || uid(), label: String(l.label || 'Prêt'), amount: Math.max(0, num(l.amount)),
          ratePct: clamp(num(l.ratePct), 0, 100), months: clamp(Math.round(num(l.months, 24)), 1, 240),
          deferralMonths: clamp(Math.round(num(l.deferralMonths)), 0, 60),
        })),
      },
      assumptions: {
        startPct: clamp(num(a.startPct, 50), 5, 100), rampMonths: clamp(Math.round(num(a.rampMonths, 6)), 0, 36),
        monthlyGrowthPct: clamp(num(a.monthlyGrowthPct, 1), -5, 15),
        creditSalesPct: clamp(num(a.creditSalesPct, 0), 0, 100),
        collectionDelayMonths: clamp(Math.round(num(a.collectionDelayMonths, 1)), 0, 6),
        inflationPct: clamp(num(a.inflationPct, 3), 0, 50), taxRatePct: clamp(num(a.taxRatePct, 25), 0, 60),
        discountRatePct: clamp(num(a.discountRatePct, 12), 0, 60), seasonality: seasonN,
      },
    };
  }

  function loanSchedule(l, N) {
    const interest = new Array(N + 1).fill(0), principal = new Array(N + 1).fill(0);
    const r = l.ratePct / 1200, d = Math.min(l.deferralMonths, l.months - 1), k = l.months - d;
    const pmt = l.amount <= 0 ? 0 : r > 0 ? (l.amount * r) / (1 - Math.pow(1 + r, -k)) : l.amount / k;
    let bal = l.amount;
    for (let m = 1; m <= Math.min(N, l.months); m++) {
      const it = bal * r;
      const pr = m <= d ? 0 : Math.min(bal, pmt - it);
      interest[m] = it; principal[m] = pr; bal -= pr;
    }
    return { interest, principal, pmt };
  }

  function npvAt(rm, cf, N, residual) {
    let v = cf[0];
    for (let m = 1; m <= N; m++) v += cf[m] / Math.pow(1 + rm, m);
    return v + residual / Math.pow(1 + rm, N);
  }
  function irrAnnual(cf, N, residual) {
    let lo = -0.5, hi = 5;
    const flo = npvAt(lo, cf, N, residual), fhi = npvAt(hi, cf, N, residual);
    if (!(flo > 0 && fhi < 0)) return null;
    for (let i = 0; i < 120; i++) {
      const mid = (lo + hi) / 2;
      if (npvAt(mid, cf, N, residual) > 0) lo = mid; else hi = mid;
    }
    return (Math.pow(1 + (lo + hi) / 2, 12) - 1) * 100;
  }

  // ------------------------------------------------------------------
  // Calcul principal. adj = coefficients de scénario / simulateur.
  // ------------------------------------------------------------------
  function compute(planRaw, adjIn) {
    const plan = normalizePlan(planRaw);
    const adj = Object.assign({ volume: 1, price: 1, unitCost: 1, fixed: 1 }, adjIn || {});
    const A = plan.assumptions, years = plan.identity.horizonYears, N = years * 12;
    const startIdx = parseInt(plan.identity.startDate.slice(5, 7), 10) - 1;
    const sched = plan.financing.loans.map((l) => loanSchedule(l, N));
    const invTotal = plan.investments.reduce((s, i) => s + i.amount, 0);
    const loanTotal = plan.financing.loans.reduce((s, l) => s + l.amount, 0);
    const financingTotal = plan.financing.ownFunds + plan.financing.grant + loanTotal;
    const g = A.monthlyGrowthPct / 100, infl = A.inflationPct / 100, cp = A.creditSalesPct / 100;

    const M = [null];
    const revArr = [0];
    let cash = financingTotal - invTotal, carry = 0, cumNet = 0;
    const cash0 = cash;
    const fcf = [-invTotal];
    let cumFcf = -invTotal, payback = null, beMonth = null, cumBeMonth = null;
    let minCash = cash0, minCashMonth = 0;
    let unitsTotalY = new Array(years + 1).fill(0);

    for (let m = 1; m <= N; m++) {
      const ramp = A.rampMonths > 0 ? Math.min(1, A.startPct / 100 + (1 - A.startPct / 100) * (m - 1) / A.rampMonths) : 1;
      const grow = Math.pow(1 + g, Math.max(0, m - 1 - A.rampMonths));
      const seas = A.seasonality ? A.seasonality[(startIdx + m - 1) % 12] : 1;
      const volF = ramp * grow * seas * adj.volume;
      let rev = 0, cogs = 0, units = 0;
      for (const o of plan.offers) {
        const u = o.monthlyVolume * volF;
        units += u; rev += u * o.price * adj.price; cogs += u * o.unitCost * adj.unitCost;
      }
      revArr[m] = rev;
      const variable = rev * plan.variableCostPct / 100;
      const yIdx = Math.floor((m - 1) / 12);
      const fixed = plan.fixedCosts.reduce((s, c) => s + c.monthly, 0) * Math.pow(1 + infl, yIdx) * adj.fixed;
      let dep = 0;
      for (const i of plan.investments) if (i.lifespanYears > 0 && m <= i.lifespanYears * 12) dep += i.amount / (i.lifespanYears * 12);
      let interest = 0, principal = 0;
      for (const s of sched) { interest += s.interest[m]; principal += s.principal[m]; }
      const ebitda = rev - cogs - variable - fixed;
      const pbt = ebitda - dep - interest;
      let tax = 0;
      if (pbt < 0) carry += -pbt; else { const use = Math.min(carry, pbt); carry -= use; tax = (pbt - use) * A.taxRatePct / 100; }
      const net = pbt - tax;
      cumNet += net;
      const receipts = rev * (1 - cp) + (m - A.collectionDelayMonths >= 1 ? revArr[m - A.collectionDelayMonths] * cp : 0);
      const cfo = receipts - cogs - variable - fixed - tax;
      const debt = interest + principal;
      cash += cfo - debt;
      fcf[m] = cfo;
      cumFcf += cfo;
      if (payback === null && cumFcf >= 0) payback = m;
      if (beMonth === null && net >= 0 && rev > 0) beMonth = m;
      if (cumBeMonth === null && cumNet >= 0 && m > 1) cumBeMonth = m;
      if (cash < minCash) { minCash = cash; minCashMonth = m; }
      unitsTotalY[yIdx + 1] += units;
      M.push({ m, rev, cogs, variable, fixed, dep, interest, principal, ebitda, pbt, tax, net, cfo, cash, cumNet, units });
    }

    // Valeur résiduelle (non décaissée) : valeur nette comptable restante des actifs
    let residual = 0;
    for (const i of plan.investments) residual += i.lifespanYears > 0 ? i.amount * Math.max(0, 1 - N / (i.lifespanYears * 12)) : i.amount;

    const Y = [];
    for (let y = 1; y <= years; y++) {
      const ms = M.slice(1).filter((x) => Math.ceil(x.m / 12) === y);
      const s = (k) => ms.reduce((t, x) => t + x[k], 0);
      const rev = s('rev'), cogs = s('cogs'), variable = s('variable'), fixed = s('fixed');
      const dep = s('dep'), interest = s('interest'), principal = s('principal'), tax = s('tax'), net = s('net'), ebitda = s('ebitda');
      const debt = interest + principal;
      const cm = rev > 0 ? (rev - cogs - variable) / rev : 0;
      const bep = cm > 0 ? (fixed + dep + interest) / cm : null;
      Y.push({
        year: y, rev, cogs, variable, fixed, dep, interest, principal, tax, net, ebitda,
        grossMargin: rev - cogs - variable, grossMarginPct: rev > 0 ? (rev - cogs - variable) / rev * 100 : 0,
        netMarginPct: rev > 0 ? net / rev * 100 : 0,
        cfo: s('cfo'), endCash: ms[ms.length - 1].cash,
        dscr: debt > 0 ? (ebitda - tax) / debt : null,
        bepRevenue: bep, safetyPct: bep !== null && rev > 0 ? (rev - bep) / rev * 100 : null,
        units: unitsTotalY[y],
      });
    }
    const dm = Math.pow(1 + A.discountRatePct / 100, 1 / 12) - 1;
    const totals = Y.reduce((t, y) => ({
      rev: t.rev + y.rev, net: t.net + y.net,
      costs: t.costs + y.cogs + y.variable + y.fixed + y.dep + y.interest + y.tax,
    }), { rev: 0, net: 0, costs: 0 });
    const cruise = Y[Math.min(1, Y.length - 1)];
    const avgPrice = (() => { const v = plan.offers.reduce((s, o) => s + o.monthlyVolume, 0); return v > 0 ? plan.offers.reduce((s, o) => s + o.monthlyVolume * o.price, 0) / v : 0; })();
    const fixedY1Monthly = plan.fixedCosts.reduce((s, c) => s + c.monthly, 0);

    return {
      plan, N, years, months: M.slice(1), yearly: Y,
      investmentTotal: invTotal, financingTotal, loanTotal,
      initialCash: cash0, minCash, minCashMonth, fundingGap: minCash < 0 ? -minCash : 0,
      reserveSuggested: fixedY1Monthly * 3,
      paybackMonth: payback, breakEvenMonth: beMonth, cumBreakEvenMonth: cumBeMonth,
      npv: npvAt(dm, fcf, N, residual), irr: irrAnnual(fcf, N, residual), residual,
      roiPct: invTotal > 0 ? totals.net / invTotal * 100 : null,
      totals, cruise,
      bepMonthly: cruise.bepRevenue !== null ? cruise.bepRevenue / 12 : null,
      bepUnitsMonthly: cruise.bepRevenue !== null && avgPrice > 0 ? cruise.bepRevenue / 12 / (avgPrice * adj.price) : null,
      avgPrice: avgPrice * adj.price,
      selfFinancingPct: financingTotal > 0 ? (plan.financing.ownFunds + plan.financing.grant) / financingTotal * 100 : 0,
      costStructure: costStructure(plan, Y[0]),
      endCash: M[N].cash,
    };
  }

  function costStructure(plan, y1) {
    const rows = [
      { label: 'Achats / coût des produits', value: y1.cogs },
      { label: 'Frais variables', value: y1.variable },
    ];
    for (const c of plan.fixedCosts) if (c.monthly > 0) rows.push({ label: c.label, value: c.monthly * 12 });
    rows.push({ label: 'Amortissements', value: y1.dep }, { label: 'Intérêts', value: y1.interest }, { label: 'Impôts', value: y1.tax });
    return rows.filter((r) => r.value > 0.5).sort((a, b) => b.value - a.value);
  }

  const SCENARIOS = {
    pessimiste: { label: 'Pessimiste', adj: { volume: 0.75, price: 0.95, unitCost: 1.08, fixed: 1.05 } },
    realiste: { label: 'Réaliste', adj: {} },
    optimiste: { label: 'Optimiste', adj: { volume: 1.2, price: 1.03, unitCost: 0.97, fixed: 1 } },
  };
  function scenarios(plan) {
    const out = {};
    for (const [k, s] of Object.entries(SCENARIOS)) {
      const r = compute(plan, s.adj);
      out[k] = {
        label: s.label, adj: s.adj, revenueY1: r.yearly[0].rev, revenueLast: r.yearly[r.years - 1].rev,
        netTotal: r.totals.net, minCash: r.minCash, paybackMonth: r.paybackMonth, npv: r.npv, irr: r.irr,
        breakEvenMonth: r.breakEvenMonth,
      };
    }
    return out;
  }
  function sensitivity(plan) {
    const base = compute(plan);
    const vars = [['price', 'Prix de vente'], ['volume', 'Volume de ventes'], ['unitCost', 'Coût d\'achat / production'], ['fixed', 'Charges fixes']];
    return vars.map(([k, label]) => ({
      key: k, label,
      cells: [-20, -10, 10, 20].map((pct) => {
        const r = compute(plan, { [k]: 1 + pct / 100 });
        return { pct, netDelta: r.totals.net - base.totals.net, net: r.totals.net, npv: r.npv };
      }),
    }));
  }

  function diagnose(result, scen) {
    const f = [], R = result, P = R.plan, cur = '';
    const add = (level, title, text) => f.push({ level, title, text });
    if (!P.offers.length || R.totals.rev <= 0) {
      add('bad', 'Aucun chiffre d\'affaires prévu', 'Renseignez au moins une offre avec un prix de vente et un volume mensuel.');
      return { score: 0, verdict: 'Plan incomplet', findings: f };
    }
    const y1 = R.yearly[0], yl = R.yearly[R.years - 1];
    if (y1.grossMarginPct >= 30) add('good', 'Bonne marge brute', `Après coûts d'achat et frais variables, il vous reste ${y1.grossMarginPct.toFixed(0)} % de chaque vente.`);
    else if (y1.grossMarginPct >= 15) add('warn', 'Marge brute moyenne', `Seulement ${y1.grossMarginPct.toFixed(0)} % de marge brute : peu de réserve pour couvrir les charges fixes. Cherchez à négocier vos achats ou relever vos prix.`);
    else add('bad', 'Marge brute trop faible', `${y1.grossMarginPct.toFixed(0)} % de marge brute : très difficile de couvrir les charges fixes. Revoyez prix et coûts d'achat.`);
    if (yl.netMarginPct >= 10) add('good', 'Rentabilité finale solide', `Marge nette de ${yl.netMarginPct.toFixed(0)} % en année ${R.years}.`);
    else if (yl.netMarginPct >= 3) add('warn', 'Rentabilité modeste', `Marge nette de ${yl.netMarginPct.toFixed(0)} % en année ${R.years} : le moindre aléa efface le bénéfice.`);
    else add('bad', 'Rentabilité insuffisante', `Marge nette de ${yl.netMarginPct.toFixed(1)} % en année ${R.years}.`);
    if (R.minCash < 0) add('bad', 'Trésorerie négative', `Il vous manquera jusqu'à ${fmt(R.fundingGap)} au mois ${R.minCashMonth}. Augmentez l'apport/le financement d'au moins ce montant, ou réduisez les investissements.`);
    else if (R.minCash < R.reserveSuggested) add('warn', 'Trésorerie juste', `Le point le plus bas est de ${fmt(R.minCash)} (mois ${R.minCashMonth}), moins de 3 mois de charges fixes (${fmt(R.reserveSuggested)}). Prévoyez un matelas de sécurité.`);
    else add('good', 'Trésorerie suffisante', `Le point le plus bas reste positif (${fmt(R.minCash)}, mois ${R.minCashMonth}).`);
    if (R.paybackMonth !== null && R.paybackMonth <= 24) add('good', 'Investissement récupéré vite', `Retour sur investissement en ${R.paybackMonth} mois.`);
    else if (R.paybackMonth !== null) add('warn', 'Retour sur investissement long', `L'investissement n'est récupéré qu'au mois ${R.paybackMonth}.`);
    else add('bad', 'Investissement non récupéré', `Sur ${R.years} an(s), les flux ne remboursent pas l'investissement initial.`);
    if (R.npv > 0) add('good', 'Projet créateur de valeur', `La VAN est positive (${fmt(R.npv)}) au taux de ${P.assumptions.discountRatePct} %.`);
    else add('warn', 'VAN négative', `Au taux de ${P.assumptions.discountRatePct} %, le projet détruit de la valeur (VAN ${fmt(R.npv)}). Placer l'argent ailleurs serait plus rentable sur cet horizon.`);
    if (R.breakEvenMonth === null) add('bad', 'Jamais rentable', 'Le résultat mensuel reste négatif sur toute la période.');
    else if (R.breakEvenMonth <= 12) add('good', 'Rentable dès la première année', `Résultat mensuel positif dès le mois ${R.breakEvenMonth}.`);
    else add('warn', 'Rentabilité tardive', `Le résultat mensuel n'est positif qu'à partir du mois ${R.breakEvenMonth} : il faudra tenir financièrement jusque-là.`);
    const dscrs = R.yearly.filter((y) => y.dscr !== null).map((y) => y.dscr);
    if (dscrs.length) {
      const mn = Math.min(...dscrs);
      if (mn >= 1.3) add('good', 'Dette confortable', `Les bénéfices couvrent ${mn.toFixed(1)} fois les remboursements au plus serré.`);
      else if (mn >= 1) add('warn', 'Dette tendue', `Couverture de la dette de ${mn.toFixed(2)} : très peu de marge pour rembourser.`);
      else add('bad', 'Remboursement non couvert', `Certaines années, le résultat ne couvre pas les remboursements (couverture ${mn.toFixed(2)}).`);
    }
    const safe = R.cruise.safetyPct;
    if (safe !== null) {
      if (safe >= 25) add('good', 'Bonne marge de sécurité', `Vous pourriez perdre ${safe.toFixed(0)} % de vos ventes avant d'être à perte.`);
      else if (safe >= 10) add('warn', 'Marge de sécurité faible', `Une baisse de ${safe.toFixed(0)} % des ventes suffit pour passer à perte.`);
      else add('bad', 'Aucune marge de sécurité', 'Vous êtes presque au seuil de rentabilité : une petite baisse des ventes vous met en perte.');
    }
    if (P.financing.ownFunds <= 0 && R.investmentTotal > 0) add('warn', 'Aucun apport personnel', 'Banques et partenaires attendent généralement un apport du porteur de projet (souvent 20 à 30 %).');
    else if (R.financingTotal > 0 && R.selfFinancingPct < 20 && R.loanTotal > 0) add('warn', 'Financement très endetté', `Apport et subventions ne couvrent que ${R.selfFinancingPct.toFixed(0)} % du financement.`);
    if (P.assumptions.creditSalesPct >= 40) add('warn', 'Beaucoup de ventes à crédit', `${P.assumptions.creditSalesPct} % de ventes encaissées avec ${P.assumptions.collectionDelayMonths} mois de retard : risque d'impayés et de trésorerie tendue.`);
    if (!P.fixedCosts.some((c) => /salaire|r[ée]mun|main-d/i.test(c.label) && c.monthly > 0)) add('warn', 'Aucun salaire prévu', 'Ni salaire ni rémunération du dirigeant : le bénéfice affiché est probablement surestimé.');
    if (scen && scen.pessimiste) {
      const s = scen.pessimiste;
      if (s.minCash < 0 || s.npv < 0) add('warn', 'Projet fragile en cas de coup dur', `Dans le scénario pessimiste (ventes -25 %, coûts en hausse), ${s.minCash < 0 ? 'la trésorerie devient négative' : 'la VAN devient négative'}.`);
      else add('good', 'Résiste au scénario pessimiste', 'Même avec des ventes en baisse de 25 %, le projet reste viable.');
    }
    let score = 100;
    for (const x of f) score -= x.level === 'bad' ? 14 : x.level === 'warn' ? 6 : 0;
    score = clamp(Math.round(score), 0, 100);
    const verdict = score >= 75 ? 'Projet solide' : score >= 55 ? 'Viable sous conditions' : score >= 35 ? 'Fragile — à retravailler' : 'Non viable en l\'état';
    return { score, verdict, findings: f };
  }

  // Compare le prévu et le réel, mois par mois (depuis la date de démarrage).
  function planVsActual(result, transactions, now) {
    const start = result.plan.identity.startDate;
    const [sy, sm] = start.split('-').map(Number);
    const today = now ? new Date(now) : new Date();
    const elapsed = (today.getFullYear() - sy) * 12 + (today.getMonth() + 1 - sm) + 1;
    if (elapsed < 1) return null;
    const n = Math.min(elapsed, result.N);
    const rows = [];
    let pRev = 0, aRev = 0, pCost = 0, aCost = 0;
    for (let i = 1; i <= n; i++) {
      const d = new Date(sy, sm - 1 + (i - 1), 1);
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const tx = transactions.filter((t) => String(t.date).slice(0, 7) === key);
      const aR = tx.filter((t) => t.type === 'income').reduce((s, t) => s + num(t.amount), 0);
      const aC = tx.filter((t) => t.type === 'expense').reduce((s, t) => s + num(t.amount), 0);
      const mm = result.months[i - 1];
      const pR = mm.rev, pC = mm.cogs + mm.variable + mm.fixed;
      rows.push({ m: i, key, planRev: pR, actRev: aR, planCost: pC, actCost: aC });
      pRev += pR; aRev += aR; pCost += pC; aCost += aC;
    }
    return {
      rows, elapsed: n, planRev: pRev, actRev: aRev, planCost: pCost, actCost: aCost,
      revPct: pRev > 0 ? aRev / pRev * 100 : null, costPct: pCost > 0 ? aCost / pCost * 100 : null,
      planProfit: pRev - pCost, actProfit: aRev - aCost,
    };
  }

  // ------------------------------------------------------------------
  // Graphiques SVG légers (aucune dépendance)
  // ------------------------------------------------------------------
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function niceScale(min, max) {
    if (max === min) { max = min + 1; }
    const span = max - min, step0 = span / 4, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((x) => x * mag).find((s) => s >= step0) || mag * 10;
    return { lo: Math.floor(min / step) * step, hi: Math.ceil(max / step) * step, step };
  }
  function chartFrame(opts, all) {
    const w = opts.w || 640, h = opts.h || 240, pl = 52, pr = 12, pt = 14, pb = 28;
    const sc = niceScale(Math.min(0, ...all), Math.max(0, ...all));
    const y = (v) => pt + (h - pt - pb) * (1 - (v - sc.lo) / (sc.hi - sc.lo));
    let grid = '';
    for (let v = sc.lo; v <= sc.hi + 1e-9; v += sc.step) {
      grid += `<line x1="${pl}" x2="${w - pr}" y1="${y(v)}" y2="${y(v)}" stroke="${opts.grid || 'rgba(143,161,192,.25)'}" stroke-width="${Math.abs(v) < 1e-9 ? 1.4 : 0.6}"/>` +
        `<text x="${pl - 6}" y="${y(v) + 3.5}" text-anchor="end" font-size="10" fill="${opts.text || '#8fa1c0'}">${fmtShort(v)}</text>`;
    }
    return { w, h, pl, pr, pt, pb, y, grid };
  }
  function legend(series, opts, w) {
    return series.map((s, i) => `<g transform="translate(${60 + i * 150},${(opts.h || 240) - 4})"><rect width="10" height="10" y="-9" rx="2" fill="${s.color}"/><text x="14" y="0" font-size="10.5" fill="${opts.text || '#8fa1c0'}">${esc(s.name)}</text></g>`).join('');
  }
  function svgLine(labels, series, opts) {
    opts = opts || {};
    const all = series.flatMap((s) => s.values);
    const F = chartFrame(opts, all), n = labels.length;
    const x = (i) => F.pl + (F.w - F.pl - F.pr) * (n <= 1 ? 0.5 : i / (n - 1));
    const every = Math.max(1, Math.ceil(n / 12));
    const xl = labels.map((l, i) => (i % every === 0 ? `<text x="${x(i)}" y="${F.h - F.pb + 14}" text-anchor="middle" font-size="10" fill="${opts.text || '#8fa1c0'}">${esc(l)}</text>` : '')).join('');
    const lines = series.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" points="${s.values.map((v, i) => x(i).toFixed(1) + ',' + F.y(v).toFixed(1)).join(' ')}"/>`).join('');
    return `<svg viewBox="0 0 ${F.w} ${F.h + 12}" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">${F.grid}${xl}${lines}${legend(series, Object.assign({}, opts, { h: F.h + 12 }), F.w)}</svg>`;
  }
  function svgBars(labels, series, opts) {
    opts = opts || {};
    const all = series.flatMap((s) => s.values);
    const F = chartFrame(opts, all), n = labels.length, k = series.length;
    const gw = (F.w - F.pl - F.pr) / n, bw = Math.min(46, (gw * 0.7) / k);
    let bars = '', xl = '';
    labels.forEach((l, i) => {
      const cx = F.pl + gw * (i + 0.5);
      series.forEach((s, j) => {
        const v = s.values[i], x0 = cx - (bw * k) / 2 + j * bw, y0 = F.y(0), y1 = F.y(v);
        bars += `<rect x="${x0.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${Math.max(1, Math.abs(y0 - y1)).toFixed(1)}" rx="2" fill="${s.color}"/>`;
      });
      xl += `<text x="${cx}" y="${F.h - F.pb + 14}" text-anchor="middle" font-size="10.5" fill="${opts.text || '#8fa1c0'}">${esc(l)}</text>`;
    });
    return `<svg viewBox="0 0 ${F.w} ${F.h + 12}" width="100%" role="img" xmlns="http://www.w3.org/2000/svg">${F.grid}${bars}${xl}${legend(series, Object.assign({}, opts, { h: F.h + 12 }), F.w)}</svg>`;
  }

  return {
    TEMPLATES, SCENARIOS, defaultPlan, normalizePlan, compute, scenarios, sensitivity, diagnose,
    planVsActual, svgLine, svgBars, fmt, fmtShort, uid,
  };
});
