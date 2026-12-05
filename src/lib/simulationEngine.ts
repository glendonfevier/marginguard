import {
  EvaluatedItem,
  RiskStatus,
  SimulationInput,
  SimulationResult,
} from '@/types/simulation';

// ---------------------------------------------------------------------------
// Konstanta aturan bisnis (satu sumber kebenaran untuk seluruh engine)
// ---------------------------------------------------------------------------
const PRICE_STEP = 500; // harga saran dibulatkan ke atas ke kelipatan Rp500
const EPSILON = 1e-6; // toleransi error floating point
const CRITICAL_MARGIN_THRESHOLD_PCT = 5; // margin di bawah ini = CRITICAL_MARGIN
const LOW_RUNWAY_THRESHOLD_DAYS = 3.5; // stok habis dalam ≤ hari ini = LOW_RUNWAY
const RESTOCK_TARGET_DAYS = 5; // target kecukupan stok setelah restock
const NO_SALES_RUNWAY_DAYS = 999; // runway untuk barang yang tidak laku sama sekali
const ZERO_PRIORITY_MARGIN_PCT = 2; // margin ≤ ini: skor prioritas restock = 0

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

// Pembulatan ke atas ke kelipatan PRICE_STEP. EPSILON mencegah hasil seperti
// 15000.000000000002 ikut terbulatkan naik menjadi 15500 karena error float.
function roundUpToStep(value: number): number {
  return Math.ceil(value / PRICE_STEP - EPSILON) * PRICE_STEP;
}

export function runSimulation(input: SimulationInput): SimulationResult {
  const { items } = input;

  // Tuas yang bukan angka valid (NaN/Infinity) diganti nilai bawaan, bukan
  // dibiarkan merambat menjadi NaN di seluruh hasil.
  const costShockPct = finiteOr(input.costShockPct, 0);
  const demandShiftPct = finiteOr(input.demandShiftPct, 0);
  const targetMarginPct = finiteOr(input.targetMarginPct, 15);
  const restockBudget = finiteOr(input.restockBudget, 0);

  const costMultiplier = Math.max(0.01, 1 + costShockPct / 100);
  const demandMultiplier = Math.max(0.05, 1 + demandShiftPct / 100);
  const targetMarginRatio = Math.min(0.99, Math.max(0, targetMarginPct / 100));

  const evaluated: EvaluatedItem[] = items.map((item) => {
    const historicalChangePct =
      item.previousCost > 0
        ? ((item.currentCost - item.previousCost) / item.previousCost) * 100
        : 0;

    // Harga modal simulasi selalu deterministik dari currentCost & costShockPct
    const simulatedCost = Math.max(0, Math.round(item.currentCost * costMultiplier));
    const simulatedDailySales = Number((item.dailySales * demandMultiplier).toFixed(2));

    const baselineMarginPct =
      item.sellingPrice > 0
        ? ((item.sellingPrice - item.currentCost) / item.sellingPrice) * 100
        : 0;

    const profitPerUnit = item.sellingPrice - simulatedCost;

    // Margin MENTAH dipakai untuk semua keputusan; versi yang dibulatkan
    // (simulatedMarginPct) hanya untuk tampilan. Tanpa ini, margin 4,96%
    // tampil "5%" dan keliru dinilai HEALTHY.
    const rawMarginPct =
      item.sellingPrice > 0 ? (profitPerUnit / item.sellingPrice) * 100 : 0;
    const simulatedMarginPct = Number(rawMarginPct.toFixed(1));

    // Jika harga jual sekarang sudah memenuhi target margin, harga saran = harga
    // jual sekarang. Pembulatan ke atas hanya berlaku saat memang perlu naik,
    // sehingga barang yang sudah memenuhi target tidak ikut dihitung "di bawah
    // target".
    const rawRecommendedPrice = simulatedCost / (1 - targetMarginRatio);
    const recommendedPrice =
      rawRecommendedPrice <= item.sellingPrice + EPSILON
        ? item.sellingPrice
        : roundUpToStep(rawRecommendedPrice);

    const runwayDays =
      simulatedDailySales > 0
        ? Number((item.stock / simulatedDailySales).toFixed(1))
        : NO_SALES_RUNWAY_DAYS;

    let riskStatus: RiskStatus = 'HEALTHY';
    if (rawMarginPct < CRITICAL_MARGIN_THRESHOLD_PCT || profitPerUnit <= 0) {
      riskStatus = 'CRITICAL_MARGIN';
    } else if (runwayDays <= LOW_RUNWAY_THRESHOLD_DAYS) {
      riskStatus = 'LOW_RUNWAY';
    }

    const urgencyFactor = runwayDays <= 2 ? 2.5 : runwayDays <= 4 ? 1.6 : 1.0;
    const viabilityFactor =
      rawMarginPct <= ZERO_PRIORITY_MARGIN_PCT ? 0 : Math.max(0.2, rawMarginPct / 10);
    const priorityScore = Number(
      (simulatedDailySales * urgencyFactor * viabilityFactor).toFixed(2)
    );

    return {
      ...item,
      historicalChangePct: Number(historicalChangePct.toFixed(1)),
      simulatedCost,
      simulatedDailySales,
      baselineMarginPct: Number(baselineMarginPct.toFixed(1)),
      simulatedMarginPct,
      profitPerUnit,
      recommendedPrice,
      runwayDays,
      riskStatus,
      priorityScore,
      recommendedRestockQty: 0,
      estimatedRestockCost: 0,
    };
  });

  // Alokasi anggaran restock secara greedy berdasarkan priorityScore tertinggi.
  // Barang berstatus CRITICAL_MARGIN (margin < 5% atau rugi) TIDAK diberi dana
  // restock: modal sebaiknya tidak dikunci di barang bermargin tipis sebelum
  // harga jualnya disesuaikan (sejalan dengan saran di ringkasan keputusan).
  let remainingBudget = Math.max(0, Math.round(restockBudget));
  const initialBudget = remainingBudget;
  const sortedIndices = evaluated
    .map((_, idx) => idx)
    .sort((a, b) => evaluated[b].priorityScore - evaluated[a].priorityScore);

  for (const idx of sortedIndices) {
    const item = evaluated[idx];
    if (
      item.riskStatus === 'CRITICAL_MARGIN' ||
      item.simulatedCost <= 0 ||
      remainingBudget < item.simulatedCost
    ) {
      continue;
    }

    const targetStock = Math.ceil(item.simulatedDailySales * RESTOCK_TARGET_DAYS);
    const neededQty = Math.max(0, targetStock - item.stock);

    if (neededQty > 0) {
      const maxAffordableQty = Math.floor(remainingBudget / item.simulatedCost);
      const allocatedQty = Math.min(neededQty, maxAffordableQty);

      if (allocatedQty > 0) {
        const spend = allocatedQty * item.simulatedCost;
        item.recommendedRestockQty = allocatedQty;
        item.estimatedRestockCost = spend;
        remainingBudget -= spend;
      }
    }
  }

  const count = evaluated.length || 1;
  const avgBaselineMarginPct = Number(
    (evaluated.reduce((acc, i) => acc + i.baselineMarginPct, 0) / count).toFixed(1)
  );
  const avgSimulatedMarginPct = Number(
    (evaluated.reduce((acc, i) => acc + i.simulatedMarginPct, 0) / count).toFixed(1)
  );
  const criticalItemsCount = evaluated.filter(
    (i) => i.riskStatus === 'CRITICAL_MARGIN'
  ).length;
  const lowRunwayItemsCount = evaluated.filter(
    (i) => i.riskStatus === 'LOW_RUNWAY'
  ).length;
  const projectedDailyProfit = Math.round(
    evaluated.reduce((acc, i) => acc + i.profitPerUnit * i.simulatedDailySales, 0)
  );
  const budgetAllocated = initialBudget - remainingBudget;

  return {
    summary: {
      avgBaselineMarginPct,
      avgSimulatedMarginPct,
      criticalItemsCount,
      lowRunwayItemsCount,
      projectedDailyProfit,
      budgetAllocated,
      budgetRemaining: remainingBudget,
    },
    evaluatedItems: evaluated,
  };
}