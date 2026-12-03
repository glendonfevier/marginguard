export interface StoreItem {
  id: string;
  name: string;
  category: string;
  previousCost: number; // Harga modal sebelumnya (Rp)
  currentCost: number;  // Harga modal dasar saat ini (Rp)
  sellingPrice: number; // Harga jual ke pembeli (Rp)
  stock: number;        // Stok fisik tersisa (unit)
  dailySales: number;   // Rata-rata terjual per hari (unit/hari)
}

export interface SimulationInput {
  items: StoreItem[];
  costShockPct: number;     // -30% s.d. +60%
  demandShiftPct: number;   // -50% s.d. +50%
  targetMarginPct: number;  // Target margin aman (misal 15%)
  restockBudget: number;    // Modal belanja ulang yang tersedia (Rp)
}

export type RiskStatus = 'CRITICAL_MARGIN' | 'LOW_RUNWAY' | 'HEALTHY';

export interface EvaluatedItem extends StoreItem {
  historicalChangePct: number; // Perubahan harga modal historis (%)
  simulatedCost: number;       // Harga modal setelah kena shock (Rp)
  simulatedDailySales: number; // Permintaan harian setelah shock
  baselineMarginPct: number;   // Margin sebelum shock (%)
  simulatedMarginPct: number;  // Margin sesudah shock (%)
  profitPerUnit: number;       // Laba bersih per unit (Rp)
  recommendedPrice: number;    // Harga jual saran agar target margin tercapai (Rp)
  runwayDays: number;          // Estimasi hari sampai stok habis
  riskStatus: RiskStatus;
  priorityScore: number;       // Skor prioritas restock
  recommendedRestockQty: number;
  estimatedRestockCost: number;
}

export interface SimulationResult {
  summary: {
    avgBaselineMarginPct: number;
    avgSimulatedMarginPct: number;
    criticalItemsCount: number;
    lowRunwayItemsCount: number;
    projectedDailyProfit: number;
    budgetAllocated: number;
    budgetRemaining: number;
  };
  evaluatedItems: EvaluatedItem[];
}

export interface ScenarioPreset {
  id: string;
  label: string;
  description: string;
  costShockPct: number;
  demandShiftPct: number;
  targetMarginPct: number;
  restockBudget: number;
}
