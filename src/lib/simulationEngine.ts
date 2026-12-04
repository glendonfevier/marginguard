import {
  EvaluatedItem,
  RiskStatus,
  SimulationInput,
  SimulationResult,
} from '@/types/simulation';

function roundToNearest500(value: number): number {
  return Math.ceil(value / 500) * 500;
}

export function runSimulation(input: SimulationInput): SimulationResult {
  const { items, costShockPct, demandShiftPct, targetMarginPct, restockBudget } = input;

  const costMultiplier = Math.max(0.01, 1 + costShockPct / 100);
  const demandMultiplier = Math.max(0.05, 1 + demandShiftPct / 100);
  const targetMarginRatio = Math.min(0.8, Math.max(0, targetMarginPct / 100));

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
    const simulatedMarginPct =
      item.sellingPrice > 0
        ? Number(((profitPerUnit / item.sellingPrice) * 100).toFixed(1))
        : 0;

    const rawRecommendedPrice =
      targetMarginRatio < 1 ? simulatedCost / (1 - targetMarginRatio) : simulatedCost;
    const recommendedPrice = Math.max(
      item.sellingPrice,
      roundToNearest500(rawRecommendedPrice)
    );

    const runwayDays =
      simulatedDailySales > 0
        ? Number((item.stock / simulatedDailySales).toFixed(1))
        : 999;

    let riskStatus: RiskStatus = 'HEALTHY';
    if (simulatedMarginPct < 5 || profitPerUnit <= 0) {
      riskStatus = 'CRITICAL_MARGIN';
    } else if (runwayDays <= 3.5) {
      riskStatus = 'LOW_RUNWAY';
    }

    const urgencyFactor = runwayDays <= 2 ? 2.5 : runwayDays <= 4 ? 1.6 : 1.0;
    const viabilityFactor =
      simulatedMarginPct <= 2 ? 0 : Math.max(0.2, simulatedMarginPct / 10);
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

  // Alokasi anggaran restock secara greedy berdasarkan priorityScore tertinggi
  let remainingBudget = Math.max(0, Math.round(restockBudget));
  const sortedIndices = evaluated
    .map((_, idx) => idx)
    .sort((a, b) => evaluated[b].priorityScore - evaluated[a].priorityScore);

  for (const idx of sortedIndices) {
    const item = evaluated[idx];
    if (
      item.simulatedMarginPct <= 2 ||
      item.simulatedCost <= 0 ||
      remainingBudget < item.simulatedCost
    ) {
      continue;
    }

    const targetStock5Days = Math.ceil(item.simulatedDailySales * 5);
    const neededQty = Math.max(0, targetStock5Days - item.stock);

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
  const budgetAllocated = Math.max(0, Math.round(restockBudget)) - remainingBudget;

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
