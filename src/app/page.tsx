'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ScenarioPreset,
  SimulationResult,
  StoreItem,
} from '@/types/simulation';

const formatRupiah = (num: number) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(num);

const formatTimeHHMM = (date: Date) =>
  date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  });

type FilterMode = 'ALL' | 'ACTION_NEEDED' | 'CRITICAL_MARGIN' | 'LOW_RUNWAY' | 'HEALTHY';
type SortKey = 'RISK' | 'MARGIN_ASC' | 'RUNWAY_ASC' | 'PROFIT_DESC';

interface DecisionBrief {
  headline: string;
  urgencyLevel: 'STABIL' | 'WASPADA' | 'KRITIS';
  topActions: string[];
  budgetNote: string;
  source: 'gemini' | 'fallback';
}

interface HistoryEntry {
  historyId: string;
  item: StoreItem;
  addedAt: string;
  origin: 'Input Manual' | 'Acak / Preset';
}

interface SliderCSSProperties extends React.CSSProperties {
  '--thumb-color': string;
}

const FALLBACK_SAMPLE_ITEMS: StoreItem[] = [
  {
    id: 'sample-1',
    name: 'Beras Premium 5kg',
    category: 'Sembako',
    previousCost: 65000,
    currentCost: 67000,
    sellingPrice: 75000,
    stock: 15,
    dailySales: 5,
  },
  {
    id: 'sample-2',
    name: 'Minyak Goreng 2L',
    category: 'Sembako',
    previousCost: 32000,
    currentCost: 33500,
    sellingPrice: 37000,
    stock: 10,
    dailySales: 4,
  },
  {
    id: 'sample-3',
    name: 'Telur Ayam 1kg',
    category: 'Protein',
    previousCost: 25000,
    currentCost: 26500,
    sellingPrice: 29500,
    stock: 8,
    dailySales: 4,
  },
  {
    id: 'sample-4',
    name: 'Gula Pasir 1kg',
    category: 'Sembako',
    previousCost: 15500,
    currentCost: 16000,
    sellingPrice: 18500,
    stock: 30,
    dailySales: 5,
  },
  {
    id: 'sample-5',
    name: 'Kopi Sachet Renteng',
    category: 'Minuman',
    previousCost: 11000,
    currentCost: 11500,
    sellingPrice: 14500,
    stock: 25,
    dailySales: 4,
  },
  {
    id: 'sample-6',
    name: 'Tepung Terigu 1kg',
    category: 'Bahan Kue',
    previousCost: 10000,
    currentCost: 10500,
    sellingPrice: 13000,
    stock: 22,
    dailySales: 3,
  },
];

function interpolateHex(hex1: string, hex2: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const c1 = parseInt(hex1.slice(1), 16);
  const c2 = parseInt(hex2.slice(1), 16);
  const r1 = (c1 >> 16) & 255;
  const g1 = (c1 >> 8) & 255;
  const b1 = c1 & 255;
  const r2 = (c2 >> 16) & 255;
  const g2 = (c2 >> 8) & 255;
  const b2 = c2 & 255;
  const r = Math.round(r1 + (r2 - r1) * clamped);
  const g = Math.round(g1 + (g2 - g1) * clamped);
  const b = Math.round(b1 + (b2 - b1) * clamped);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function getContrastText(hex: string): string {
  const c = parseInt(hex.slice(1), 16);
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.58 ? '#0C2340' : '#FFFFFF';
}

function getCostShockColor(val: number): string {
  if (val === 0) return '#0284C7';
  if (val < 0) {
    const abs = Math.abs(val);
    if (abs <= 50) return interpolateHex('#0284C7', '#0EA5E9', abs / 50);
    return interpolateHex('#0EA5E9', '#06B6D4', (abs - 50) / 49);
  }
  if (val <= 35) return interpolateHex('#0284C7', '#F59E0B', val / 35);
  if (val <= 70) return interpolateHex('#F59E0B', '#F43F5E', (val - 35) / 35);
  return interpolateHex('#F43F5E', '#E11D48', (val - 70) / 30);
}

function getDemandShiftColor(val: number): string {
  if (val === 0) return '#0284C7';
  if (val < 0) {
    const abs = Math.abs(val);
    if (abs <= 48) return interpolateHex('#0284C7', '#F59E0B', abs / 48);
    return interpolateHex('#F59E0B', '#F43F5E', (abs - 48) / 47);
  }
  if (val <= 50) return interpolateHex('#0284C7', '#06B6D4', val / 50);
  return interpolateHex('#06B6D4', '#38BDF8', (val - 50) / 50);
}

function getTargetMarginColor(val: number): string {
  if (val <= 25) return interpolateHex('#0284C7', '#0EA5E9', val / 25);
  if (val <= 60) return interpolateHex('#0EA5E9', '#06B6D4', (val - 25) / 35);
  return interpolateHex('#06B6D4', '#2563EB', (val - 60) / 40);
}

function buildBipolarTrack(
  val: number,
  min: number,
  max: number,
  activeColor: string
): string {
  const zeroPct = ((0 - min) / (max - min)) * 100;
  const valPct = ((val - min) / (max - min)) * 100;
  const base = 'rgba(186, 230, 253, 0.75)';
  if (val === 0) return base;
  if (val > 0) {
    return `linear-gradient(to right, ${base} 0%, ${base} ${zeroPct}%, ${activeColor} ${zeroPct}%, ${activeColor} ${valPct}%, ${base} ${valPct}%, ${base} 100%)`;
  }
  return `linear-gradient(to right, ${base} 0%, ${base} ${valPct}%, ${activeColor} ${valPct}%, ${activeColor} ${zeroPct}%, ${base} ${zeroPct}%, ${base} 100%)`;
}

interface FormulaTooltipProps {
  title: string;
  formula: string;
  note?: string;
}

function FormulaTooltip({ title, formula, note }: FormulaTooltipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean }>({
    top: 0,
    left: 0,
    placeAbove: false,
  });
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const tooltipWidth = 272;
    const margin = 12;
    const rawLeft = rect.left + rect.width / 2 - tooltipWidth / 2;
    const clampedLeft = Math.max(
      margin,
      Math.min(window.innerWidth - tooltipWidth - margin, rawLeft)
    );
    const placeAbove = rect.bottom + 145 > window.innerHeight && rect.top > 150;
    const top = placeAbove ? rect.top - 8 : rect.bottom + 8;
    setCoords({ top, left: clampedLeft, placeAbove });
  };

  const handleOpen = () => {
    updatePosition();
    setOpen(true);
  };

  return (
    <span className="relative inline-flex items-center">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Lihat rumus ${title}`}
        onMouseEnter={handleOpen}
        onMouseLeave={() => setOpen(false)}
        onFocus={handleOpen}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            setOpen(false);
          } else {
            handleOpen();
          }
        }}
        className="ml-1.5 inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full border border-sky-300/90 bg-white/90 font-mono-num text-[10px] font-bold text-sky-700 transition hover:border-sky-500 hover:bg-sky-600 hover:text-white"
      >
        ƒ
      </button>

      {open && (
        <div
          style={{
            position: 'fixed',
            top: coords.top,
            left: coords.left,
            width: 272,
            transform: coords.placeAbove ? 'translateY(-100%)' : 'none',
          }}
          className="pointer-events-none z-50 rounded-2xl border border-sky-300/40 bg-[#0B1221]/95 p-3 text-left text-white shadow-xl backdrop-blur-md"
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
            Rumus • {title}
          </div>
          <div className="mt-1 rounded-lg bg-white/10 px-2 py-1.5 font-mono-num text-[11px] font-semibold leading-snug text-emerald-300">
            {formula}
          </div>
          {note && (
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-slate-300">
              {note}
            </p>
          )}
        </div>
      )}
    </span>
  );
}

export default function MarginGuardPage() {
  const [sampleItems, setSampleItems] = useState<StoreItem[]>(FALLBACK_SAMPLE_ITEMS);
  const [items, setItems] = useState<StoreItem[]>([]);
  const [presets, setPresets] = useState<ScenarioPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>('baseline');

  const [addedHistory, setAddedHistory] = useState<HistoryEntry[]>([]);

  const [filterMode, setFilterMode] = useState<FilterMode>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('RISK');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddDrawer, setShowAddDrawer] = useState<boolean>(false);
  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editingPriceDraft, setEditingPriceDraft] = useState<string>('');

  const [costShockPct, setCostShockPct] = useState<number>(0);
  const [demandShiftPct, setDemandShiftPct] = useState<number>(0);
  const [targetMarginPct, setTargetMarginPct] = useState<number>(15);
  const [restockBudget, setRestockBudget] = useState<number>(1500000);

  const [result, setResult] = useState<SimulationResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [brief, setBrief] = useState<DecisionBrief | null>(null);
  const [analyzingBrief, setAnalyzingBrief] = useState<boolean>(false);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Sembako');
  const [newCost, setNewCost] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newStock, setNewStock] = useState('');
  const [newSales, setNewSales] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const addItemInputRef = useRef<HTMLInputElement | null>(null);
  const briefAbortRef = useRef<AbortController | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      briefAbortRef.current?.abort();
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    };
  }, []);

  // Muat preset skenario & katalog contoh (tanpa mengisi tabel awal agar toko mulai dari 0 barang)
  useEffect(() => {
    let active = true;
    async function loadInitial() {
      try {
        const res = await fetch('/api/presets');
        const data = await res.json();
        if (!active) return;
        if (Array.isArray(data.items) && data.items.length > 0) {
          setSampleItems(data.items);
        }
        setPresets(data.presets ?? []);
      } catch {
        // Tetap gunakan FALLBACK_SAMPLE_ITEMS jika server presets belum siap
      }
    }
    loadInitial();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Jalankan simulasi hanya ketika sudah ada minimal 1 barang
  useEffect(() => {
    briefAbortRef.current?.abort();
    setAnalyzingBrief(false);

    if (items.length === 0) {
      setResult(null);
      setBrief(null);
      setErrorMsg(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/simulate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            items,
            costShockPct,
            demandShiftPct,
            targetMarginPct,
            restockBudget,
          }),
        });
        const data = await res.json();
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setErrorMsg(data.error || 'Terjadi kesalahan pada proses simulasi.');
        } else {
          setResult(data);
          setBrief(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg('Koneksi ke API simulasi terputus.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 60);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [items, costShockPct, demandShiftPct, targetMarginPct, restockBudget]);

  const recordHistoryBatch = (
    batch: StoreItem[],
    origin: HistoryEntry['origin']
  ) => {
    const now = formatTimeHHMM(new Date());
    setAddedHistory((prev) => {
      const updated = [...prev];
      const freshEntries: HistoryEntry[] = [];

      batch.forEach((item, index) => {
        const dupIdx = updated.findIndex(
          (e) =>
            e.item.name.toLowerCase() === item.name.toLowerCase() &&
            e.item.category === item.category &&
            e.item.currentCost === item.currentCost &&
            e.item.sellingPrice === item.sellingPrice
        );

        if (dupIdx !== -1) {
          updated[dupIdx] = {
            ...updated[dupIdx],
            item: { ...item },
            addedAt: now,
          };
        } else {
          freshEntries.push({
            historyId: `hist-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
            item: { ...item },
            addedAt: now,
            origin,
          });
        }
      });

      return [...freshEntries, ...updated];
    });
  };

  const handleGenerateBrief = async () => {
    if (!result) return;
    briefAbortRef.current?.abort();
    const controller = new AbortController();
    briefAbortRef.current = controller;

    setAnalyzingBrief(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          result,
          costShockPct,
          demandShiftPct,
          targetMarginPct,
        }),
      });
      const data = await res.json();
      if (controller.signal.aborted) return;

      if (res.ok) {
        setBrief(data);
      } else {
        setErrorMsg(data.error || 'Gagal menyusun catatan saran langkah.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setErrorMsg('Gagal menghubungi layanan analisis.');
    } finally {
      if (!controller.signal.aborted) {
        setAnalyzingBrief(false);
      }
    }
  };

  const applyPreset = (preset: ScenarioPreset) => {
    setActivePresetId(preset.id);
    setCostShockPct(preset.costShockPct);
    setDemandShiftPct(preset.demandShiftPct);
    setTargetMarginPct(preset.targetMarginPct);
    setRestockBudget(preset.restockBudget);

    if (items.length === 0 && sampleItems.length > 0) {
      const seeded = sampleItems.map((it, idx) => ({
        ...it,
        id: `${it.id}-${Date.now()}-${idx}`,
      }));
      setItems(seeded);
      recordHistoryBatch(seeded, 'Acak / Preset');
    }
  };

  const handleRandomScenario = () => {
    const randomCost = Math.floor(Math.random() * 61) - 15; // -15% s.d. +45%
    const randomDemand = Math.floor(Math.random() * 61) - 25; // -25% s.d. +35%
    const budgets = [800000, 1500000, 2200000, 3000000];
    const randomBudget = budgets[Math.floor(Math.random() * budgets.length)];

    setActivePresetId('custom');
    setCostShockPct(randomCost);
    setDemandShiftPct(randomDemand);
    setRestockBudget(randomBudget);

    if (items.length === 0 && sampleItems.length > 0) {
      const seeded = sampleItems.map((it, idx) => ({
        ...it,
        id: `${it.id}-${Date.now()}-${idx}`,
      }));
      setItems(seeded);
      recordHistoryBatch(seeded, 'Acak / Preset');
    }
  };

  // Reset mengosongkan seluruh barang dan mengembalikan tuas ke titik awal
  const handleResetAll = () => {
    briefAbortRef.current?.abort();
    setAnalyzingBrief(false);
    setItems([]);
    setResult(null);
    setBrief(null);
    setErrorMsg(null);
    setActivePresetId('baseline');
    setCostShockPct(0);
    setDemandShiftPct(0);
    setTargetMarginPct(15);
    setRestockBudget(1500000);
    setFilterMode('ALL');
    setSearchQuery('');
  };

  const handleApplyRecommendedPrice = (itemId: string, recommendedPrice: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? { ...item, sellingPrice: Math.max(item.sellingPrice, recommendedPrice) }
          : item
      )
    );
  };

  const handleApplyAllRecommendedPrices = () => {
    if (!result) return;
    const priceMap = new Map(
      result.evaluatedItems.map((i) => [
        i.id,
        Math.max(i.sellingPrice, i.recommendedPrice),
      ])
    );
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        sellingPrice: priceMap.get(item.id) ?? item.sellingPrice,
      }))
    );
  };

  const commitInlinePrice = (itemId: string) => {
    const parsed = Math.round(Number(editingPriceDraft));
    if (parsed > 0) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === itemId ? { ...item, sellingPrice: parsed } : item
        )
      );
    }
    setEditingPriceId(null);
  };

  const adjustItemStock = (itemId: string, delta: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? { ...item, stock: Math.max(0, item.stock + delta) }
          : item
      )
    );
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cost = Number(newCost);
    const price = Number(newPrice);
    const stock = Number(newStock);
    const sales = Number(newSales);

    if (!newName.trim() || cost <= 0 || price <= 0 || stock < 0 || sales <= 0) {
      setErrorMsg('Lengkapi nama barang, harga modal, harga jual, stok, dan rata-rata laku per hari.');
      return;
    }

    const newItem: StoreItem = {
      id: `item-${Date.now()}`,
      name: newName.trim(),
      category: newCategory,
      previousCost: cost,
      currentCost: cost,
      sellingPrice: price,
      stock,
      dailySales: sales,
    };

    setItems((prev) => [newItem, ...prev]);
    recordHistoryBatch([newItem], 'Input Manual');
    setNewName('');
    setNewCost('');
    setNewPrice('');
    setNewStock('');
    setNewSales('');
    setShowAddDrawer(false);
  };

  const handleReaddFromHistory = (entry: HistoryEntry) => {
    const newId = `item-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const restoredItem: StoreItem = {
      ...entry.item,
      id: newId,
    };
    const now = formatTimeHHMM(new Date());
    setItems((prev) => [restoredItem, ...prev]);
    setAddedHistory((prev) =>
      prev.map((h) =>
        h.historyId === entry.historyId
          ? { ...h, item: restoredItem, addedAt: now }
          : h
      )
    );
  };

  // Hapus barang tanpa batas minimum (sisa 1 barang pun tetap bisa dihapus menjadi 0)
  const handleDeleteItem = (id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const activeItemIds = useMemo(() => new Set(items.map((i) => i.id)), [items]);

  const processedItems = useMemo(() => {
    if (!result) return [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = result.evaluatedItems.filter((item) => {
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      if (!matchesSearch) return false;

      if (filterMode === 'CRITICAL_MARGIN') return item.riskStatus === 'CRITICAL_MARGIN';
      if (filterMode === 'LOW_RUNWAY') return item.riskStatus === 'LOW_RUNWAY';
      if (filterMode === 'HEALTHY') return item.riskStatus === 'HEALTHY';
      if (filterMode === 'ACTION_NEEDED') {
        return (
          item.riskStatus !== 'HEALTHY' ||
          item.recommendedRestockQty > 0 ||
          item.sellingPrice < item.recommendedPrice
        );
      }
      return true;
    });

    const riskWeight = { CRITICAL_MARGIN: 3, LOW_RUNWAY: 2, HEALTHY: 1 };

    return [...filtered].sort((a, b) => {
      if (sortKey === 'MARGIN_ASC') return a.simulatedMarginPct - b.simulatedMarginPct;
      if (sortKey === 'RUNWAY_ASC') return a.runwayDays - b.runwayDays;
      if (sortKey === 'PROFIT_DESC') {
        return (
          b.profitPerUnit * b.simulatedDailySales -
          a.profitPerUnit * a.simulatedDailySales
        );
      }
      const wDiff = riskWeight[b.riskStatus] - riskWeight[a.riskStatus];
      if (wDiff !== 0) return wDiff;
      return b.priorityScore - a.priorityScore;
    });
  }, [result, searchQuery, filterMode, sortKey, targetMarginPct]);

  const healthyCount = useMemo(() => {
    if (!result) return 0;
    return result.evaluatedItems.filter((i) => i.riskStatus === 'HEALTHY').length;
  }, [result]);

  const underTargetCount = useMemo(() => {
    if (!result) return 0;
    return result.evaluatedItems.filter((i) => i.sellingPrice < i.recommendedPrice).length;
  }, [result]);

  const marginDelta = useMemo(() => {
    if (!result) return 0;
    return Number(
      (result.summary.avgSimulatedMarginPct - result.summary.avgBaselineMarginPct).toFixed(1)
    );
  }, [result]);

  const budgetUsagePct = useMemo(() => {
    if (!result || restockBudget <= 0) return 0;
    return Math.min(
      100,
      Math.round((result.summary.budgetAllocated / restockBudget) * 100)
    );
  }, [result, restockBudget]);

  const draftMarginPreview = useMemo(() => {
    const c = Number(newCost);
    const p = Number(newPrice);
    if (c > 0 && p > 0) {
      const profit = p - c;
      const pct = Math.round((profit / p) * 1000) / 10;
      return { profit, pct };
    }
    return null;
  }, [newCost, newPrice]);

  const costColor = getCostShockColor(costShockPct);
  const demandColor = getDemandShiftColor(demandShiftPct);
  const marginColor = getTargetMarginColor(targetMarginPct);
  const marginFillPct = (targetMarginPct / 100) * 100;

  return (
    <div className="relative min-h-screen overflow-x-clip bg-gradient-to-br from-[#E0F2FE] via-[#F0F9FF] to-[#DBEAFE] text-[#0C2340]">
      {/* Blob biru lembut dekoratif di latar belakang */}
      <div className="pointer-events-none fixed -left-24 -top-24 h-80 w-80 rounded-full bg-sky-300/35 blur-3xl" />
      <div className="pointer-events-none fixed right-0 top-1/3 h-96 w-96 rounded-full bg-blue-300/30 blur-3xl" />
      <div className="pointer-events-none fixed bottom-0 left-1/3 h-80 w-80 rounded-full bg-cyan-200/40 blur-3xl" />

      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/80 bg-white/70 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="glass-pill-btn flex h-10 w-10 items-center justify-center rounded-2xl font-mono-num text-sm font-bold text-white">
              MG
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-[#0C2340]">
                  MarginGuard
                </h1>
                <span className="rounded-full border border-sky-200 bg-sky-100/85 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                  {loading ? 'Menghitung...' : `${items.length} barang`}
                </span>
              </div>
              <p className="text-xs text-sky-900/75">
                Simulasi dampak kenaikan modal, perubahan permintaan, dan prioritas restock toko
              </p>
            </div>
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:flex-initial">
            <div className="relative w-full sm:w-56">
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama atau kategori..."
                className="w-full rounded-full border border-white/90 bg-white/80 px-4 py-1.5 pr-10 text-xs font-medium text-[#0C2340] placeholder-sky-800/45 shadow-inner transition focus:border-sky-400 focus:bg-white focus:outline-none"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-[11px] font-bold text-sky-700 hover:text-sky-950"
                >
                  ✕
                </button>
              ) : (
                <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md bg-sky-100/80 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-sky-700 sm:inline-block">
                  /
                </kbd>
              )}
            </div>

            <button
              type="button"
              onClick={handleRandomScenario}
              className="cursor-pointer whitespace-nowrap rounded-full border border-white/90 bg-white/80 px-3.5 py-1.5 text-xs font-bold text-sky-900 shadow-2xs transition hover:bg-white active:scale-95"
            >
              🎲 Acak Skenario
            </button>

            <button
              type="button"
              onClick={() => {
                setShowAddDrawer((v) => !v);
                if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
                        focusTimerRef.current = setTimeout(() => addItemInputRef.current?.focus(), 60);
              }}
              className="glass-pill-btn cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold text-white transition active:scale-95"
            >
              {showAddDrawer ? 'Tutup Form' : '+ Barang'}
            </button>

            <button
              type="button"
              onClick={handleResetAll}
              className="cursor-pointer whitespace-nowrap rounded-full border border-white/90 bg-white/75 px-3 py-1.5 text-xs font-bold text-sky-900 transition hover:bg-white active:scale-95"
            >
              Reset
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">
        {errorMsg && (
          <div className="glass-panel mb-5 flex items-center justify-between gap-3 rounded-2xl border-rose-200 bg-rose-50/90 px-4 py-3 text-xs font-semibold text-rose-800">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="cursor-pointer rounded-full bg-rose-100 px-2.5 py-1 font-bold text-rose-800 hover:bg-rose-200"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Form Tambah Barang */}
        {showAddDrawer && (
          <section className="glass-panel mb-6 rounded-3xl p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#0C2340]">
                  Tambah Barang Baru
                </h2>
                <p className="text-xs text-sky-900/75">
                  Masukkan detail barang untuk langsung dihitung di dalam simulasi.
                </p>
              </div>
              {draftMarginPreview && (
                <div className="rounded-full border border-sky-200 bg-sky-100/85 px-3.5 py-1 font-mono-num text-xs font-bold text-sky-900">
                  Margin awal: {draftMarginPreview.pct}% ({formatRupiah(draftMarginPreview.profit)}/unit)
                </div>
              )}
            </div>

            <form
              onSubmit={handleAddItem}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6"
            >
              <input
                ref={addItemInputRef}
                type="text"
                placeholder="Nama barang (mis. Air Mineral)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="rounded-2xl border border-white/90 bg-white/80 px-3.5 py-2 text-xs font-semibold text-[#0C2340] placeholder-sky-800/45 focus:border-sky-400 focus:bg-white focus:outline-none lg:col-span-2"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                className="rounded-2xl border border-white/90 bg-white/80 px-3.5 py-2 text-xs font-semibold text-[#0C2340] focus:border-sky-400 focus:bg-white focus:outline-none"
              >
                <option value="Sembako">Sembako</option>
                <option value="Protein">Protein</option>
                <option value="Minuman">Minuman</option>
                <option value="Bahan Kue">Bahan Kue</option>
                <option value="Lainnya">Lainnya</option>
              </select>
              <input
                type="number"
                min={1}
                placeholder="Modal (Rp)"
                value={newCost}
                onChange={(e) => setNewCost(e.target.value)}
                className="rounded-2xl border border-white/90 bg-white/80 px-3.5 py-2 font-mono-num text-xs font-semibold text-[#0C2340] placeholder-sky-800/45 focus:border-sky-400 focus:bg-white focus:outline-none"
              />
              <input
                type="number"
                min={1}
                placeholder="Harga jual (Rp)"
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value)}
                className="rounded-2xl border border-white/90 bg-white/80 px-3.5 py-2 font-mono-num text-xs font-semibold text-[#0C2340] placeholder-sky-800/45 focus:border-sky-400 focus:bg-white focus:outline-none"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  placeholder="Stok"
                  value={newStock}
                  onChange={(e) => setNewStock(e.target.value)}
                  className="w-1/2 rounded-2xl border border-white/90 bg-white/80 px-3 py-2 font-mono-num text-xs font-semibold text-[#0C2340] placeholder-sky-800/45 focus:border-sky-400 focus:bg-white focus:outline-none"
                />
                <input
                  type="number"
                  min={1}
                  placeholder="Laku/hr"
                  value={newSales}
                  onChange={(e) => setNewSales(e.target.value)}
                  className="w-1/2 rounded-2xl border border-white/90 bg-white/80 px-3 py-2 font-mono-num text-xs font-semibold text-[#0C2340] placeholder-sky-800/45 focus:border-sky-400 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 sm:col-span-2 lg:col-span-6">
                <button
                  type="button"
                  onClick={() => setShowAddDrawer(false)}
                  className="cursor-pointer rounded-full border border-white/90 bg-white/75 px-4 py-2 text-xs font-bold text-sky-900 hover:bg-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="glass-pill-btn cursor-pointer rounded-full px-5 py-2 text-xs font-bold text-white"
                >
                  Masukkan ke Simulasi
                </button>
              </div>
            </form>
          </section>
        )}

        {/* 3 Kartu Ringkasan Utama (Perlu Perhatian & Barang Aman sudah disatukan) */}
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Kartu 1: Rata-rata Margin */}
          <div className="glass-panel flex flex-col justify-between rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center">
                <span className="text-xs font-bold text-sky-950">
                  Rata-rata Margin
                </span>
                <FormulaTooltip
                  title="Rata-rata Margin"
                  formula="Σ [((Harga Jual − Modal Simulasi) / Harga Jual) × 100%] / Jumlah Barang"
                  note="Selisih persentase di kanan menunjukkan perubahan dibanding margin awal sebelum simulasi."
                />
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono-num text-[11px] font-bold ${
                  !result
                    ? 'bg-white/80 text-sky-700'
                    : marginDelta < 0
                    ? 'bg-rose-100 text-rose-700'
                    : marginDelta > 0
                    ? 'bg-sky-200/80 text-sky-950'
                    : 'bg-white/90 text-sky-800'
                }`}
              >
                {!result ? '0%' : marginDelta > 0 ? `+${marginDelta}%` : `${marginDelta}%`}
              </span>
            </div>

            <div className="my-3 flex items-baseline gap-2">
              <span className="font-mono-num text-3xl font-bold tracking-tight text-[#0C2340] sm:text-4xl">
                {result ? `${result.summary.avgSimulatedMarginPct}%` : '—'}
              </span>
              <span className="font-mono-num text-xs font-medium text-sky-900/70">
                target {targetMarginPct}%
              </span>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] font-medium text-sky-900/75">
                {!result
                  ? 'Tambahkan barang untuk mulai menghitung'
                  : underTargetCount > 0
                  ? `${underTargetCount} barang di bawah target margin`
                  : 'Seluruh barang memenuhi target margin'}
              </span>
              {result && underTargetCount > 0 && (
                <button
                  type="button"
                  onClick={handleApplyAllRecommendedPrices}
                  className="glass-pill-btn cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold text-white transition active:scale-95"
                >
                  Naikkan Semua
                </button>
              )}
            </div>
          </div>

          {/* Kartu 2: Estimasi Laba / Hari & Alokasi Restock */}
          <div className="glass-panel flex flex-col justify-between rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center">
                <span className="text-xs font-bold text-sky-950">
                  Estimasi Laba / Hari
                </span>
                <FormulaTooltip
                  title="Estimasi Laba & Alokasi Restock"
                  formula="Laba/Hari = Σ [(Harga Jual − Modal Simulasi) × Laku Harian Simulasi]"
                  note="Persentase restock = (Modal Terpakai / Total Modal Belanja Restock) × 100%."
                />
              </div>
              <span className="rounded-full bg-white/85 px-2.5 py-0.5 font-mono-num text-[11px] font-bold text-sky-800">
                {budgetUsagePct}% restock
              </span>
            </div>

            <div className="my-3">
              <span
                className={`font-mono-num text-2xl font-bold tracking-tight sm:text-3xl ${
                  result && result.summary.projectedDailyProfit < 0
                    ? 'text-rose-700'
                    : 'text-[#0C2340]'
                }`}
              >
                {result ? formatRupiah(result.summary.projectedDailyProfit) : 'Rp0'}
              </span>
            </div>

            <div className="pt-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-sky-200/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-blue-600 transition-all duration-200"
                  style={{ width: `${budgetUsagePct}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between font-mono-num text-[11px] text-sky-900/75">
                <span>
                  Terpakai {result ? formatRupiah(result.summary.budgetAllocated) : 'Rp0'}
                </span>
                <span>
                  Sisa {result ? formatRupiah(result.summary.budgetRemaining) : formatRupiah(restockBudget)}
                </span>
              </div>
            </div>
          </div>

          {/* Kartu 3: Status Kondisi Barang (Gabungan Perlu Perhatian + Kondisi Sehat) */}
          {(() => {
            const totalCount = items.length;
            const criticalCount = result?.summary.criticalItemsCount ?? 0;
            const lowRunwayCount = result?.summary.lowRunwayItemsCount ?? 0;
            const criticalPct = totalCount > 0 ? Math.round((criticalCount / totalCount) * 100) : 0;
            const lowRunwayPct = totalCount > 0 ? Math.round((lowRunwayCount / totalCount) * 100) : 0;
            const healthyPct = totalCount > 0 ? Math.round((healthyCount / totalCount) * 100) : 0;

            return (
              <div className="glass-panel flex flex-col justify-between rounded-3xl p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center">
                    <span className="text-xs font-bold text-sky-950">
                      Status Kondisi Barang
                    </span>
                    <FormulaTooltip
                      title="Klasifikasi Kondisi Barang"
                      formula="Kritis: Margin < 5% atau Laba ≤ 0 | Menipis: Runway ≤ 3,5 hr | Sehat: Margin ≥ 5% & Runway > 3,5 hr"
                      note="Menampilkan jumlah barang pada tiap kategori status dari total seluruh barang di toko."
                    />
                  </div>
                  {filterMode !== 'ALL' ? (
                    <button
                      type="button"
                      onClick={() => setFilterMode('ALL')}
                      className="cursor-pointer rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-sky-800 hover:bg-white"
                    >
                      Reset Filter
                    </button>
                  ) : (
                    <span className="rounded-full bg-white/85 px-2.5 py-0.5 font-mono-num text-[11px] font-bold text-sky-800">
                      Total {totalCount} barang
                    </span>
                  )}
                </div>

                {/* Bilah proporsi 3 status dari total barang */}
                <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-sky-200/70">
                  {totalCount > 0 && (
                    <>
                      {criticalCount > 0 && (
                        <div
                          className="h-full bg-rose-400 transition-all duration-200"
                          style={{ width: `${(criticalCount / totalCount) * 100}%` }}
                          title={`Margin Kritis: ${criticalCount} dari ${totalCount} barang`}
                        />
                      )}
                      {lowRunwayCount > 0 && (
                        <div
                          className="h-full bg-amber-400 transition-all duration-200"
                          style={{ width: `${(lowRunwayCount / totalCount) * 100}%` }}
                          title={`Stok Menipis: ${lowRunwayCount} dari ${totalCount} barang`}
                        />
                      )}
                      {healthyCount > 0 && (
                        <div
                          className="h-full bg-sky-500 transition-all duration-200"
                          style={{ width: `${(healthyCount / totalCount) * 100}%` }}
                          title={`Kondisi Sehat: ${healthyCount} dari ${totalCount} barang`}
                        />
                      )}
                    </>
                  )}
                </div>

                <div className="my-2.5 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFilterMode((m) => (m === 'CRITICAL_MARGIN' ? 'ALL' : 'CRITICAL_MARGIN'))
                    }
                    className={`cursor-pointer rounded-2xl border p-2.5 text-left transition active:scale-95 ${
                      filterMode === 'CRITICAL_MARGIN'
                        ? 'border-rose-400 bg-rose-100/90'
                        : 'border-white/90 bg-white/75 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-baseline gap-1 font-mono-num">
                      <span className="text-xl font-bold text-rose-700">
                        {criticalCount}
                      </span>
                      <span className="text-[11px] font-semibold text-rose-900/60">
                        / {totalCount}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-rose-900">
                      Margin Kritis
                    </div>
                    <div className="mt-0.5 text-[9.5px] leading-tight text-sky-900/65">
                      {totalCount > 0 ? `${criticalPct}% • Margin < 5%` : 'Margin < 5% / rugi'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFilterMode((m) => (m === 'LOW_RUNWAY' ? 'ALL' : 'LOW_RUNWAY'))
                    }
                    className={`cursor-pointer rounded-2xl border p-2.5 text-left transition active:scale-95 ${
                      filterMode === 'LOW_RUNWAY'
                        ? 'border-amber-400 bg-amber-100/90'
                        : 'border-white/90 bg-white/75 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-baseline gap-1 font-mono-num">
                      <span className="text-xl font-bold text-amber-700">
                        {lowRunwayCount}
                      </span>
                      <span className="text-[11px] font-semibold text-amber-900/60">
                        / {totalCount}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-amber-900">
                      Stok Menipis
                    </div>
                    <div className="mt-0.5 text-[9.5px] leading-tight text-sky-900/65">
                      {totalCount > 0 ? `${lowRunwayPct}% • ≤ 3,5 hari` : 'Habis ≤ 3,5 hari'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setFilterMode((m) => (m === 'HEALTHY' ? 'ALL' : 'HEALTHY'))
                    }
                    className={`cursor-pointer rounded-2xl border p-2.5 text-left transition active:scale-95 ${
                      filterMode === 'HEALTHY'
                        ? 'border-sky-500 bg-sky-100/95'
                        : 'border-white/90 bg-white/75 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-baseline gap-1 font-mono-num">
                      <span className="text-xl font-bold text-sky-700">
                        {healthyCount}
                      </span>
                      <span className="text-[11px] font-semibold text-sky-900/60">
                        / {totalCount}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-sky-950">
                      Kondisi Sehat
                    </div>
                    <div className="mt-0.5 text-[9.5px] leading-tight text-sky-900/65">
                      {totalCount > 0 ? `${healthyPct}% • Laba & stok aman` : 'Laba & stok aman'}
                    </div>
                  </button>
                </div>

                <span className="font-mono-num text-[11px] text-sky-900/75">
                  {totalCount === 0
                    ? 'Belum ada barang untuk diklasifikasikan.'
                    : filterMode === 'CRITICAL_MARGIN'
                    ? `Menampilkan ${criticalCount} dari ${totalCount} barang (Margin Kritis).`
                    : filterMode === 'LOW_RUNWAY'
                    ? `Menampilkan ${lowRunwayCount} dari ${totalCount} barang (Stok Menipis).`
                    : filterMode === 'HEALTHY'
                    ? `Menampilkan ${healthyCount} dari ${totalCount} barang (Kondisi Sehat).`
                    : `Dari total ${totalCount} barang • Klik kotak status untuk filter.`}
                </span>
              </div>
            );
          })()}
        </section>

        {/* Main Workspace */}
        <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Kolom Kiri */}
          <div className="space-y-6 xl:col-span-8">
            <section className="glass-panel overflow-hidden rounded-3xl">
              <div className="flex flex-col justify-between gap-3 border-b border-white/80 p-5 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-extrabold text-[#0C2340]">
                    Daftar Barang &amp; Simulasi
                  </h2>
                  <p className="mt-0.5 text-xs text-sky-900/75">
                    Klik <strong>Harga Jual</strong> untuk mengubah harga satuan, tekan <strong>- / +</strong> pada stok, atau arahkan kursor ke ikon <strong>ƒ</strong> untuk melihat rumus.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-full border border-white/90 bg-white/65 p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setFilterMode('ALL')}
                      className={`cursor-pointer rounded-full px-3 py-1 font-bold transition ${
                        filterMode === 'ALL'
                          ? 'bg-sky-600 text-white'
                          : 'text-sky-900/75 hover:text-[#0C2340]'
                      }`}
                    >
                      Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setFilterMode('ACTION_NEEDED')}
                      className={`cursor-pointer rounded-full px-3 py-1 font-bold transition ${
                        filterMode === 'ACTION_NEEDED'
                          ? 'bg-sky-600 text-white'
                          : 'text-sky-900/75 hover:text-[#0C2340]'
                      }`}
                    >
                      Perlu Tindakan
                    </button>
                  </div>

                  <select
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as SortKey)}
                    aria-label="Urutkan barang"
                    className="cursor-pointer rounded-full border border-white/90 bg-white/80 px-3 py-1.5 text-xs font-bold text-sky-950 focus:border-sky-400 focus:outline-none"
                  >
                    <option value="RISK">Urut: Prioritas</option>
                    <option value="MARGIN_ASC">Urut: Margin Terkecil</option>
                    <option value="RUNWAY_ASC">Urut: Stok Tercepat Habis</option>
                    <option value="PROFIT_DESC">Urut: Laba Tertinggi</option>
                  </select>
                </div>
              </div>

              {items.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-100 text-lg font-bold text-sky-700">
                    +
                  </div>
                  <h3 className="mt-3 text-sm font-extrabold text-[#0C2340]">
                    Belum ada barang di dalam toko
                  </h3>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-sky-900/75">
                    Tambahkan barang secara manual untuk menghitung margin dan prioritas restock, atau gunakan <strong>Acak Skenario</strong> untuk mencoba dengan data contoh warung.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddDrawer(true);
                        if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
                        focusTimerRef.current = setTimeout(() => addItemInputRef.current?.focus(), 60);
                      }}
                      className="glass-pill-btn cursor-pointer rounded-full px-4 py-2 text-xs font-bold text-white transition active:scale-95"
                    >
                      + Tambah Barang Pertama
                    </button>
                    <button
                      type="button"
                      onClick={handleRandomScenario}
                      className="cursor-pointer rounded-full border border-sky-200 bg-white/90 px-4 py-2 text-xs font-bold text-sky-900 transition hover:bg-white active:scale-95"
                    >
                      🎲 Acak Skenario &amp; Isi Contoh
                    </button>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/80 bg-white/55 text-[11px] font-bold uppercase tracking-wider text-sky-900/75">
                        <th className="py-3 pl-5 pr-3">Barang &amp; Profil</th>
                        <th className="px-3 py-3">
                          <span className="inline-flex items-center">
                            Modal
                            <FormulaTooltip
                              title="Harga Modal Simulasi"
                              formula="Modal Awal × (1 + Perubahan Modal %)"
                              note="Dihitung otomatis dari harga modal dasar dikalikan persentase kenaikan/penurunan modal."
                            />
                          </span>
                        </th>
                        <th className="px-3 py-3">
                          <span className="inline-flex items-center">
                            Harga Jual
                            <FormulaTooltip
                              title="Harga Jual Toko"
                              formula="Input Harga Jual per Unit (Rp)"
                              note="Klik angka harga jual pada baris barang untuk mengedit secara langsung."
                            />
                          </span>
                        </th>
                        <th className="px-3 py-3">
                          <span className="inline-flex items-center">
                            Margin
                            <FormulaTooltip
                              title="Margin & Laba per Unit"
                              formula="Margin (%) = ((Harga Jual − Modal Simulasi) / Harga Jual) × 100%"
                              note="Laba/Unit = Harga Jual − Modal Simulasi."
                            />
                          </span>
                        </th>
                        <th className="px-3 py-3">
                          <span className="inline-flex items-center">
                            Runway
                            <FormulaTooltip
                              title="Runway (Umur Stok)"
                              formula="Stok Tersisa / (Laku Harian × (1 + Perubahan Permintaan %))"
                              note="Estimasi berapa hari lagi stok habis. Status Menipis aktif jika ≤ 3,5 hari."
                            />
                          </span>
                        </th>
                        <th className="px-3 py-3">
                          <span className="inline-flex items-center">
                            Restock
                            <FormulaTooltip
                              title="Alokasi Restock Cerdas"
                              formula="Kebutuhan = ⌈Laku Harian Simulasi × 5 hari⌉ − Stok"
                              note="Modal dibagi berurutan berdasarkan Skor Prioritas = Laku Harian × Urgensi × Faktor Margin (dilewati jika status Margin Kritis < 5%)."
                            />
                          </span>
                        </th>
                        <th className="sticky right-0 bg-sky-50/95 py-3 pl-3 pr-5 text-right backdrop-blur-xs">
                          <span className="inline-flex items-center justify-end">
                            Aksi
                            <FormulaTooltip
                              title="Harga Jual Saran"
                              formula="Kelipatan Rp500 ke atas dari [Modal Simulasi / (1 − Target Margin %)]"
                              note="Menjaga harga saran minimal sama dengan harga jual saat ini agar target margin tercapai."
                            />
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sky-100/90">
                      {processedItems.map((item) => {
                        const needsPriceAdjustment =
                          item.sellingPrice < item.recommendedPrice;

                        const marginBarWidth = Math.max(
                          0,
                          Math.min(100, (item.simulatedMarginPct / 40) * 100)
                        );

                        // Bio ringkas yang menjelaskan kondisi spesifik tiap barang
                        const itemBio =
                          item.profitPerUnit <= 0
                            ? `Rugi ${formatRupiah(Math.abs(item.profitPerUnit))}/unit — segera sesuaikan harga jual`
                            : item.riskStatus === 'CRITICAL_MARGIN'
                            ? `Margin kritis ${item.simulatedMarginPct}% (di bawah batas aman 5%)`
                            : item.riskStatus === 'LOW_RUNWAY'
                            ? `Margin ${item.simulatedMarginPct}% aman, namun stok habis dalam ${item.runwayDays} hari`
                            : `Margin sehat ${item.simulatedMarginPct}% • Stok mencukupi untuk ${item.runwayDays} hari`;

                        return (
                          <tr
                            key={item.id}
                            className="group transition-colors hover:bg-white/65"
                          >
                            <td className="py-3.5 pl-5 pr-3">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                    item.riskStatus === 'CRITICAL_MARGIN'
                                      ? 'bg-rose-400'
                                      : item.riskStatus === 'LOW_RUNWAY'
                                      ? 'bg-amber-400'
                                      : 'bg-sky-500'
                                  }`}
                                />
                                <span className="font-bold text-[#0C2340]">{item.name}</span>
                              </div>

                              <p className="mt-0.5 pl-4.5 text-[11px] text-sky-900/75">
                                {itemBio}
                              </p>

                              <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-4.5 text-[11px] text-sky-900/70">
                                <span className="rounded-full bg-sky-100/90 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                                  {item.category}
                                </span>
                                <div className="inline-flex items-center gap-1 rounded-full border border-sky-200/80 bg-white/85 px-1.5 py-0.5 font-mono-num">
                                  <button
                                    type="button"
                                    onClick={() => adjustItemStock(item.id, -1)}
                                    className="cursor-pointer px-1 font-bold text-sky-700 hover:text-sky-950"
                                  >
                                    -
                                  </button>
                                  <span className="font-semibold text-[#0C2340]">
                                    Stok {item.stock}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => adjustItemStock(item.id, 1)}
                                    className="cursor-pointer px-1 font-bold text-sky-700 hover:text-sky-950"
                                  >
                                    +
                                  </button>
                                </div>
                                <span className="font-mono-num">
                                  Laku {item.simulatedDailySales}/hr
                                </span>
                              </div>
                            </td>

                            <td className="px-3 py-3.5 font-mono-num">
                              <div className="font-bold text-[#0C2340]">
                                {formatRupiah(item.simulatedCost)}
                              </div>
                              <div className="text-[11px] text-sky-900/55">
                                Awal {formatRupiah(item.currentCost)}
                              </div>
                            </td>

                            <td className="px-3 py-3.5 font-mono-num">
                              {editingPriceId === item.id ? (
                                <input
                                  type="number"
                                  autoFocus
                                  value={editingPriceDraft}
                                  onChange={(e) => setEditingPriceDraft(e.target.value)}
                                  onBlur={() => commitInlinePrice(item.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') commitInlinePrice(item.id);
                                    if (e.key === 'Escape') setEditingPriceId(null);
                                  }}
                                  className="no-spinner w-24 rounded-xl border border-sky-400 bg-white px-2.5 py-1 text-xs font-bold text-[#0C2340] focus:outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPriceId(item.id);
                                    setEditingPriceDraft(String(item.sellingPrice));
                                  }}
                                  title="Klik untuk mengubah harga jual"
                                  className="cursor-pointer rounded-xl border border-dashed border-sky-300 bg-white/75 px-2.5 py-1 font-bold text-[#0C2340] transition hover:border-sky-500 hover:bg-white"
                                >
                                  {formatRupiah(item.sellingPrice)}
                                </button>
                              )}
                            </td>

                            <td className="px-3 py-3.5 font-mono-num">
                              <div
                                className={`font-bold ${
                                  item.riskStatus === 'CRITICAL_MARGIN'
                                    ? 'text-rose-600'
                                    : item.simulatedMarginPct < targetMarginPct
                                    ? 'text-amber-600'
                                    : 'text-sky-700'
                                }`}
                              >
                                {item.simulatedMarginPct}%{' '}
                                <span className="font-normal text-sky-900/55">
                                  ({formatRupiah(item.profitPerUnit)})
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-sky-200/70">
                                <div
                                  className={`h-full rounded-full transition-all duration-200 ${
                                    item.riskStatus === 'CRITICAL_MARGIN'
                                      ? 'bg-rose-400'
                                      : item.simulatedMarginPct < targetMarginPct
                                      ? 'bg-amber-400'
                                      : 'bg-sky-500'
                                  }`}
                                  style={{ width: `${marginBarWidth}%` }}
                                />
                              </div>
                            </td>

                            <td className="px-3 py-3.5 font-mono-num">
                              <span
                                className={`inline-block rounded-full px-2.5 py-0.5 font-bold ${
                                  item.runwayDays <= 3.5
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-white/80 text-sky-900'
                                }`}
                              >
                                {item.runwayDays} hr
                              </span>
                            </td>

                            <td className="px-3 py-3.5 font-mono-num">
                              {item.recommendedRestockQty > 0 ? (
                                <div>
                                  <div className="font-bold text-[#0C2340]">
                                    +{item.recommendedRestockQty} unit
                                  </div>
                                  <div className="text-[11px] text-sky-900/60">
                                    {formatRupiah(item.estimatedRestockCost)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-[11px] text-sky-900/55">
                                  {item.riskStatus === 'CRITICAL_MARGIN' ? 'Naikkan harga dulu' : 'Cukup'}
                                </span>
                              )}
                            </td>

                            <td className="sticky right-0 bg-sky-50/95 py-3.5 pl-3 pr-5 text-right backdrop-blur-xs group-hover:bg-white/95">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {needsPriceAdjustment && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleApplyRecommendedPrice(
                                        item.id,
                                        item.recommendedPrice
                                      )
                                    }
                                    className="glass-pill-btn cursor-pointer whitespace-nowrap rounded-full px-3 py-1.5 font-mono-num text-[11px] font-bold text-white transition active:scale-95"
                                  >
                                    Set {formatRupiah(item.recommendedPrice)}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(item.id)}
                                  className="cursor-pointer rounded-full border border-sky-200 bg-white/80 px-2.5 py-1.5 text-[11px] font-bold text-sky-800/70 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                                  title="Hapus barang dari simulasi"
                                >
                                  ✕
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}

                      {processedItems.length === 0 && (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-10 text-center text-xs font-medium text-sky-900/65"
                          >
                            Tidak ada barang yang sesuai dengan filter saat ini.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Catatan Saran Langkah (AI Decision Brief) */}
            <section className="glass-panel rounded-3xl p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-extrabold text-[#0C2340]">
                    Catatan Saran Langkah
                  </h2>
                  <p className="mt-0.5 text-xs text-sky-900/75">
                    {brief?.source === 'gemini'
                      ? 'Dirangkum oleh Gemini berdasarkan skenario simulasi yang sedang aktif.'
                      : 'Ringkasan rekomendasi langkah operasional berdasarkan hasil kalkulasi simulasi.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateBrief}
                  disabled={analyzingBrief || !result}
                  className="glass-pill-btn cursor-pointer self-start rounded-full px-4 py-2 text-xs font-bold text-white transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto"
                >
                  {analyzingBrief
                    ? 'Merangkum...'
                    : brief
                    ? 'Perbarui Catatan'
                    : 'Buat Catatan Saran'}
                </button>
              </div>

              {brief && (
                <div className="mt-4 space-y-3 rounded-2xl border border-white/90 bg-white/75 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-bold text-[#0C2340]">{brief.headline}</p>
                    <span
                      className={`shrink-0 rounded-full px-3 py-0.5 font-mono-num text-[11px] font-bold ${
                        brief.urgencyLevel === 'KRITIS'
                          ? 'bg-rose-100 text-rose-700'
                          : brief.urgencyLevel === 'WASPADA'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {brief.urgencyLevel}
                    </span>
                  </div>

                  <ul className="space-y-1.5 text-xs text-sky-950/85">
                    {brief.topActions.map((action, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono-num font-bold text-sky-600">
                          •
                        </span>
                        <span>{action}</span>
                      </li>
                    ))}
                  </ul>

                  {brief.budgetNote && (
                    <p className="border-t border-sky-200/70 pt-2.5 text-xs font-medium text-sky-900/75">
                      {brief.budgetNote}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Riwayat Barang Ditambahkan (History) */}
            <section className="glass-panel rounded-3xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-extrabold text-[#0C2340]">
                      Riwayat Input Barang
                    </h2>
                    <span className="rounded-full bg-sky-100/90 px-2.5 py-0.5 font-mono-num text-[11px] font-bold text-sky-800">
                      {addedHistory.length} catatan
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-sky-900/75">
                    Daftar barang yang pernah Anda tambahkan atau muat ke dalam simulasi sesi ini.
                  </p>
                </div>

                {addedHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAddedHistory([])}
                    className="cursor-pointer rounded-full border border-white/90 bg-white/80 px-3 py-1.5 text-xs font-bold text-sky-900 transition hover:bg-white"
                  >
                    Bersihkan Riwayat
                  </button>
                )}
              </div>

              {addedHistory.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-sky-200 bg-white/55 px-4 py-6 text-center text-xs text-sky-900/70">
                  Belum ada riwayat input barang. Barang yang Anda tambahkan lewat <strong>+ Barang</strong> atau <strong>Acak Skenario</strong> akan tercatat di sini.
                </div>
              ) : (
                <div className="mt-4 max-h-64 space-y-2 overflow-y-auto pr-1">
                  {addedHistory.map((entry) => {
                    const isStillActive = activeItemIds.has(entry.item.id);
                    return (
                      <div
                        key={entry.historyId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/90 bg-white/75 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-[#0C2340]">
                              {entry.item.name}
                            </span>
                            <span className="rounded-full bg-sky-100/90 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                              {entry.item.category}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                entry.origin === 'Input Manual'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-indigo-100 text-indigo-800'
                              }`}
                            >
                              {entry.origin}
                            </span>
                            <span className="font-mono-num text-[10.5px] text-sky-900/60">
                              {entry.addedAt}
                            </span>
                          </div>
                          <div className="mt-1 font-mono-num text-[11px] text-sky-900/75">
                            Modal {formatRupiah(entry.item.currentCost)} • Jual{' '}
                            {formatRupiah(entry.item.sellingPrice)} • Stok awal{' '}
                            {entry.item.stock} unit • Laku {entry.item.dailySales}/hr
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {isStillActive ? (
                            <span className="rounded-full bg-sky-100 px-2.5 py-1 text-[11px] font-bold text-sky-800">
                              Aktif di Tabel
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleReaddFromHistory(entry)}
                              className="glass-pill-btn cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold text-white transition active:scale-95"
                            >
                              + Masukkan Lagi
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Kolom Kanan: Preset & Tuas Simulasi */}
          <aside className="space-y-6 xl:col-span-4">
            <section className="glass-panel rounded-3xl p-5">
              <h2 className="text-sm font-extrabold text-[#0C2340]">
                Pilih Skenario Cepat
              </h2>
              <div className="mt-3 space-y-2">
                {presets.map((preset) => {
                  const isActive = activePresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition active:scale-[0.99] ${
                        isActive
                          ? 'border-sky-300 bg-white/95 text-[#0C2340] shadow-2xs'
                          : 'border-white/80 bg-white/55 text-[#0C2340] hover:bg-white/80'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-extrabold sm:text-sm">
                          {preset.label}
                        </div>
                        <div className="mt-0.5 text-xs text-sky-900/75">
                          {preset.description}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          isActive
                            ? 'bg-sky-600 text-white'
                            : 'bg-white/80 text-sky-800'
                        }`}
                      >
                        {isActive ? 'Aktif' : 'Terapkan'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="glass-panel space-y-4 rounded-3xl p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-[#0C2340]">
                  Atur Tuas Simulasi
                </h2>
                <span className="rounded-full bg-white/85 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                  {activePresetId === 'custom' ? 'Kustom' : 'Preset'}
                </span>
              </div>

              {/* Perubahan Harga Modal */}
              <div className="rounded-2xl border border-white/90 bg-white/65 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="inline-flex items-center text-sky-950">
                    Harga Modal
                    <FormulaTooltip
                      title="Tuas Perubahan Modal"
                      formula="Modal Simulasi = Modal Dasar × (1 + Persentase / 100)"
                      note="Menguji dampak kenaikan atau penurunan harga kulakan dari pemasok."
                    />
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setCostShockPct((v) => Math.max(-99, v - 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-sky-200 bg-white font-mono-num font-bold text-sky-800 hover:bg-sky-50"
                    >
                      -
                    </button>
                    <span
                      style={{
                        backgroundColor: costColor,
                        color: getContrastText(costColor),
                      }}
                      className="min-w-[62px] rounded-full px-2.5 py-0.5 text-center font-mono-num font-bold shadow-2xs"
                    >
                      {costShockPct > 0 ? `+${costShockPct}%` : `${costShockPct}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setCostShockPct((v) => Math.min(100, v + 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-sky-200 bg-white font-mono-num font-bold text-sky-800 hover:bg-sky-50"
                    >
                      +
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={-99}
                  max={100}
                  step={1}
                  value={costShockPct}
                  onChange={(e) => {
                    setActivePresetId('custom');
                    setCostShockPct(Number(e.target.value));
                  }}
                  style={
                    {
                      background: buildBipolarTrack(costShockPct, -99, 100, costColor),
                      '--thumb-color': costColor,
                    } as SliderCSSProperties
                  }
                  className="mg-slider mt-3 w-full"
                />

                <div className="relative mt-1.5 flex justify-between font-mono-num text-[10px] text-sky-900/60">
                  <span>-99%</span>
                  <span className="absolute left-[49.75%] -translate-x-1/2 font-bold text-sky-800">
                    0%
                  </span>
                  <span>+100%</span>
                </div>
              </div>

              {/* Pergeseran Permintaan */}
              <div className="rounded-2xl border border-white/90 bg-white/65 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="inline-flex items-center text-sky-950">
                    Permintaan Pembeli
                    <FormulaTooltip
                      title="Tuas Pergeseran Permintaan"
                      formula="Laku Harian Simulasi = Laku Harian Dasar × (1 + Persentase / 100)"
                      note="Rentang -95% s.d. +100% sesuai batas perhitungan runway pada simulationEngine."
                    />
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setDemandShiftPct((v) => Math.max(-95, v - 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-sky-200 bg-white font-mono-num font-bold text-sky-800 hover:bg-sky-50"
                    >
                      -
                    </button>
                    <span
                      style={{
                        backgroundColor: demandColor,
                        color: getContrastText(demandColor),
                      }}
                      className="min-w-[62px] rounded-full px-2.5 py-0.5 text-center font-mono-num font-bold shadow-2xs"
                    >
                      {demandShiftPct > 0 ? `+${demandShiftPct}%` : `${demandShiftPct}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setDemandShiftPct((v) => Math.min(100, v + 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-sky-200 bg-white font-mono-num font-bold text-sky-800 hover:bg-sky-50"
                    >
                      +
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={-95}
                  max={100}
                  step={1}
                  value={demandShiftPct}
                  onChange={(e) => {
                    setActivePresetId('custom');
                    setDemandShiftPct(Number(e.target.value));
                  }}
                  style={
                    {
                      background: buildBipolarTrack(demandShiftPct, -95, 100, demandColor),
                      '--thumb-color': demandColor,
                    } as SliderCSSProperties
                  }
                  className="mg-slider mt-3 w-full"
                />

                <div className="relative mt-1.5 flex justify-between font-mono-num text-[10px] text-sky-900/60">
                  <span>-95%</span>
                  <span className="absolute left-[48.72%] -translate-x-1/2 font-bold text-sky-800">
                    0%
                  </span>
                  <span>+100%</span>
                </div>
              </div>

              {/* Target Margin Aman (skala 0% - 50% - 100%) */}
              <div className="rounded-2xl border border-white/90 bg-white/65 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="inline-flex items-center text-sky-950">
                    Target Margin
                    <FormulaTooltip
                      title="Target Margin Aman"
                      formula="Harga Saran = Modal Simulasi / (1 − Target Margin %)"
                      note="Batas perhitungan efektif di simulationEngine dibatasi maksimal 99% untuk mencegah pembagian dengan nol pada 100%."
                    />
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setTargetMarginPct((v) => Math.max(0, v - 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-sky-200 bg-white font-mono-num font-bold text-sky-800 hover:bg-sky-50"
                    >
                      -
                    </button>
                    <span
                      style={{
                        backgroundColor: marginColor,
                        color: getContrastText(marginColor),
                      }}
                      className="min-w-[62px] rounded-full px-2.5 py-0.5 text-center font-mono-num font-bold shadow-2xs"
                    >
                      {targetMarginPct}%
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setTargetMarginPct((v) => Math.min(100, v + 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-sky-200 bg-white font-mono-num font-bold text-sky-800 hover:bg-sky-50"
                    >
                      +
                    </button>
                  </div>
                </div>

                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={targetMarginPct}
                  onChange={(e) => {
                    setActivePresetId('custom');
                    setTargetMarginPct(Number(e.target.value));
                  }}
                  style={
                    {
                      background: `linear-gradient(to right, ${marginColor} 0%, ${marginColor} ${marginFillPct}%, rgba(186, 230, 253, 0.75) ${marginFillPct}%, rgba(186, 230, 253, 0.75) 100%)`,
                      '--thumb-color': marginColor,
                    } as SliderCSSProperties
                  }
                  className="mg-slider mt-3 w-full"
                />

                <div className="mt-1.5 flex justify-between font-mono-num text-[10px] text-sky-900/60">
                  <span>0%</span>
                  <span className="font-bold text-sky-800">50%</span>
                  <span>100%</span>
                </div>
              </div>

              {/* Modal Belanja Restock */}
              <div className="rounded-2xl border border-white/90 bg-white/65 p-3.5">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center text-xs font-bold text-sky-950">
                    Modal Belanja Restock
                    <FormulaTooltip
                      title="Anggaran Belanja Restock"
                      formula="Alokasi = Σ (Unit Beli × Modal Simulasi) ≤ Modal Belanja"
                      note="Dibagi secara greedy ke barang dengan Skor Prioritas tertinggi sampai anggaran habis."
                    />
                  </label>
                  <span className="font-mono-num text-xs font-bold text-sky-900">
                    {formatRupiah(restockBudget)}
                  </span>
                </div>

                <input
                  type="number"
                  min={0}
                  step={100000}
                  value={restockBudget}
                  onChange={(e) => {
                    setActivePresetId('custom');
                    setRestockBudget(Math.max(0, Number(e.target.value)));
                  }}
                  className="mt-2 w-full rounded-xl border border-white/90 bg-white/85 px-3.5 py-2 font-mono-num text-xs font-bold text-[#0C2340] focus:border-sky-400 focus:bg-white focus:outline-none"
                />

                <div className="mt-2 grid grid-cols-3 gap-1.5 font-mono-num text-[11px]">
                  {[750000, 1500000, 3000000].map((presetBudget) => (
                    <button
                      key={presetBudget}
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setRestockBudget(presetBudget);
                      }}
                      className={`cursor-pointer rounded-full py-1 font-bold transition ${
                        restockBudget === presetBudget
                          ? 'glass-pill-btn text-white'
                          : 'border border-white/90 bg-white/75 text-sky-900 hover:bg-white'
                      }`}
                    >
                      {presetBudget === 750000
                        ? '750 rb'
                        : presetBudget === 1500000
                        ? '1,5 jt'
                        : '3 jt'}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}