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

type FilterMode = 'ALL' | 'ACTION_NEEDED' | 'CRITICAL_MARGIN' | 'LOW_RUNWAY' | 'HEALTHY';
type SortKey = 'RISK' | 'MARGIN_ASC' | 'RUNWAY_ASC' | 'PROFIT_DESC';

interface DecisionBrief {
  headline: string;
  urgencyLevel: 'STABIL' | 'WASPADA' | 'KRITIS';
  topActions: string[];
  budgetNote: string;
  source: 'gemini' | 'fallback';
}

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
    if (abs <= 50) return interpolateHex('#0284C7', '#F59E0B', abs / 50);
    return interpolateHex('#F59E0B', '#F43F5E', (abs - 50) / 49);
  }
  if (val <= 50) return interpolateHex('#0284C7', '#06B6D4', val / 50);
  return interpolateHex('#06B6D4', '#38BDF8', (val - 50) / 50);
}

function getTargetMarginColor(val: number): string {
  if (val <= 20) return interpolateHex('#0284C7', '#0EA5E9', val / 20);
  if (val <= 60) return interpolateHex('#0EA5E9', '#06B6D4', (val - 20) / 40);
  return interpolateHex('#06B6D4', '#2563EB', (val - 60) / 39);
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

export default function MarginGuardPage() {
  const [initialItems, setInitialItems] = useState<StoreItem[]>([]);
  const [items, setItems] = useState<StoreItem[]>([]);
  const [presets, setPresets] = useState<ScenarioPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>('baseline');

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
  const [loading, setLoading] = useState<boolean>(true);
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

  useEffect(() => {
    let active = true;
    async function loadInitial() {
      try {
        const res = await fetch('/api/presets');
        const data = await res.json();
        if (!active) return;
        const loadedItems = data.items ?? [];
        setInitialItems(loadedItems);
        setItems(loadedItems);
        setPresets(data.presets ?? []);
      } catch {
        if (active) setErrorMsg('Gagal memuat data awal dari server.');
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

  useEffect(() => {
    if (items.length === 0) return;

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
          setErrorMsg(data.error || 'Terjadi kesalahan simulasi.');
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

  const handleGenerateBrief = async () => {
    if (!result) return;
    setAnalyzingBrief(true);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          result,
          costShockPct,
          demandShiftPct,
          targetMarginPct,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setBrief(data);
      } else {
        setErrorMsg(data.error || 'Gagal menyusun ringkasan keputusan.');
      }
    } catch {
      setErrorMsg('Gagal menghubungi layanan analisis.');
    } finally {
      setAnalyzingBrief(false);
    }
  };

  const applyPreset = (preset: ScenarioPreset) => {
    setActivePresetId(preset.id);
    setCostShockPct(preset.costShockPct);
    setDemandShiftPct(preset.demandShiftPct);
    setTargetMarginPct(preset.targetMarginPct);
    setRestockBudget(preset.restockBudget);
  };

  const handleRandomScenario = () => {
    const randomCost = Math.floor(Math.random() * 56) - 15;
    const randomDemand = Math.floor(Math.random() * 66) - 25;
    const budgets = [800000, 1500000, 2200000, 3000000];
    const randomBudget = budgets[Math.floor(Math.random() * budgets.length)];

    setActivePresetId('custom');
    setCostShockPct(randomCost);
    setDemandShiftPct(randomDemand);
    setRestockBudget(randomBudget);
  };

  const handleResetAll = () => {
    const baseline = presets.find((p) => p.id === 'baseline');
    if (baseline) applyPreset(baseline);
    if (initialItems.length > 0) {
      setItems(initialItems);
    }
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
      setErrorMsg('Lengkapi nama barang dan angka modal, harga jual, stok, serta laku/hari.');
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
    setNewName('');
    setNewCost('');
    setNewPrice('');
    setNewStock('');
    setNewSales('');
    setShowAddDrawer(false);
  };

  const handleDeleteItem = (id: string) => {
    if (items.length <= 1) {
      setErrorMsg('Minimal harus ada 1 barang di dalam simulasi.');
      return;
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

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
          item.simulatedMarginPct < targetMarginPct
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
  const marginFillPct = (targetMarginPct / 99) * 100;

  return (
    <div className="relative min-h-screen overflow-x-clip bg-gradient-to-br from-[#E0F2FE] via-[#F0F9FF] to-[#DBEAFE] text-[#0C2340]">
      {/* Blob biru lembut dekoratif di latar belakang */}
      <div className="pointer-events-none fixed -left-24 -top-24 h-80 w-80 rounded-full bg-sky-300/35 blur-3xl" />
      <div className="pointer-events-none fixed right-0 top-1/3 h-96 w-96 rounded-full bg-blue-300/30 blur-3xl" />
      <div className="pointer-events-none fixed bottom-0 left-1/3 h-80 w-80 rounded-full bg-cyan-200/40 blur-3xl" />

      {/* Top Glass Bar */}
      <header className="sticky top-0 z-30 border-b border-white/80 bg-white/65 backdrop-blur-md">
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
                <span className="rounded-full border border-sky-200 bg-sky-100/80 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                  {loading ? 'ngitung...' : `${items.length} item`}
                </span>
              </div>
              <p className="text-xs text-sky-900/70">
                Simulasi margin, permintaan, dan restock toko dengan gaya biru glass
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
                placeholder="Cari barang..."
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
                setTimeout(() => addItemInputRef.current?.focus(), 60);
              }}
              className="glass-pill-btn cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold text-white transition active:scale-95"
            >
              {showAddDrawer ? 'Tutup' : '+ Barang'}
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

        {/* Drawer Tambah Barang */}
        {showAddDrawer && (
          <section className="glass-panel mb-6 rounded-3xl p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-[#0C2340]">
                  Tambah Barang Baru
                </h2>
                <p className="text-xs text-sky-900/70">
                  Masukkan detail barang biar langsung masuk hitungan simulasi.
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

        {/* Kartu Ringkasan Glossy Blue */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* Rata-rata Margin */}
          <div className="glass-panel flex flex-col justify-between rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-950">
                Rata-rata Margin
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono-num text-[11px] font-bold ${
                  marginDelta < 0
                    ? 'bg-rose-100 text-rose-700'
                    : marginDelta > 0
                    ? 'bg-sky-200/80 text-sky-950'
                    : 'bg-white/90 text-sky-800'
                }`}
              >
                {marginDelta > 0 ? `+${marginDelta}%` : `${marginDelta}%`}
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
              <span className="text-[11px] font-medium text-sky-900/70">
                {underTargetCount > 0
                  ? `${underTargetCount} barang di bawah target`
                  : 'Semua aman di atas target'}
              </span>
              {underTargetCount > 0 && (
                <button
                  type="button"
                  onClick={handleApplyAllRecommendedPrices}
                  className="glass-pill-btn cursor-pointer rounded-full px-3 py-1 text-[11px] font-bold text-white transition active:scale-95"
                >
                  Naikkan Harga
                </button>
              )}
            </div>
          </div>

          {/* Estimasi Laba / Hari */}
          <div className="glass-panel flex flex-col justify-between rounded-3xl p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-sky-950">
                Estimasi Laba / Hari
              </span>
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
                {result ? formatRupiah(result.summary.projectedDailyProfit) : '—'}
              </span>
            </div>

            <div className="pt-1">
              <div className="h-2 w-full overflow-hidden rounded-full bg-sky-200/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-blue-600 transition-all duration-200"
                  style={{ width: `${budgetUsagePct}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between font-mono-num text-[11px] text-sky-900/70">
                <span>
                  Pakai {result ? formatRupiah(result.summary.budgetAllocated) : 'Rp0'}
                </span>
                <span>
                  Sisa {result ? formatRupiah(result.summary.budgetRemaining) : 'Rp0'}
                </span>
              </div>
            </div>
          </div>

          {/* Perlu Perhatian */}
          <div className="glass-panel flex flex-col justify-between rounded-3xl p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-sky-950">
                Perlu Perhatian
              </span>
              {filterMode !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setFilterMode('ALL')}
                  className="cursor-pointer rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-sky-800 hover:bg-white"
                >
                  Lihat Semua
                </button>
              )}
            </div>

            <div className="my-2.5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setFilterMode((m) => (m === 'CRITICAL_MARGIN' ? 'ALL' : 'CRITICAL_MARGIN'))
                }
                className={`cursor-pointer rounded-2xl border p-3 text-left transition active:scale-95 ${
                  filterMode === 'CRITICAL_MARGIN'
                    ? 'border-rose-400 bg-rose-100/90'
                    : 'border-white/90 bg-white/75 hover:bg-white'
                }`}
              >
                <div className="font-mono-num text-xl font-bold text-rose-700">
                  {result?.summary.criticalItemsCount ?? 0}
                </div>
                <div className="text-[11px] font-semibold text-sky-900/75">
                  Margin Kritis
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setFilterMode((m) => (m === 'LOW_RUNWAY' ? 'ALL' : 'LOW_RUNWAY'))
                }
                className={`cursor-pointer rounded-2xl border p-3 text-left transition active:scale-95 ${
                  filterMode === 'LOW_RUNWAY'
                    ? 'border-amber-400 bg-amber-100/90'
                    : 'border-white/90 bg-white/75 hover:bg-white'
                }`}
              >
                <div className="font-mono-num text-xl font-bold text-amber-700">
                  {result?.summary.lowRunwayItemsCount ?? 0}
                </div>
                <div className="text-[11px] font-semibold text-sky-900/75">
                  Stok &lt; 3,5 hr
                </div>
              </button>
            </div>

            <span className="text-[11px] text-sky-900/70">
              Klik kotak untuk memfilter tabel.
            </span>
          </div>

          {/* Kondisi Aman */}
          <div className="glass-panel flex flex-col justify-between rounded-3xl p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-sky-950">
                Barang Aman
              </span>
              <span className="rounded-full bg-white/85 px-2.5 py-0.5 font-mono-num text-[11px] font-bold text-sky-800">
                {items.length > 0
                  ? `${Math.round((healthyCount / items.length) * 100)}%`
                  : '0%'}
              </span>
            </div>

            <div className="my-3 flex items-baseline gap-2">
              <button
                type="button"
                onClick={() =>
                  setFilterMode((m) => (m === 'HEALTHY' ? 'ALL' : 'HEALTHY'))
                }
                className="cursor-pointer font-mono-num text-3xl font-bold tracking-tight text-sky-700 transition hover:scale-105 sm:text-4xl"
              >
                {healthyCount}
              </button>
              <span className="font-mono-num text-xs font-medium text-sky-900/70">
                dari {items.length} barang
              </span>
            </div>

            <span className="text-[11px] text-sky-900/70">
              Margin dan umur stok masih aman.
            </span>
          </div>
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
                  <p className="mt-0.5 text-xs text-sky-900/70">
                    Klik <strong>Harga Jual</strong> buat ubah harga satuan, atau tekan <strong>- / +</strong> di stok.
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
                      Perlu Cek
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

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/80 bg-white/55 text-[11px] font-bold uppercase tracking-wider text-sky-900/70">
                      <th className="py-3 pl-5 pr-3">Barang &amp; Stok</th>
                      <th className="px-3 py-3">Modal</th>
                      <th className="px-3 py-3">Harga Jual</th>
                      <th className="px-3 py-3">Margin</th>
                      <th className="px-3 py-3">Runway</th>
                      <th className="px-3 py-3">Restock</th>
                      <th className="sticky right-0 bg-sky-50/95 py-3 pl-3 pr-5 text-right backdrop-blur-xs">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sky-100/90">
                    {processedItems.map((item) => {
                      const needsPriceAdjustment =
                        item.sellingPrice < item.recommendedPrice &&
                        (item.riskStatus === 'CRITICAL_MARGIN' ||
                          item.simulatedMarginPct < targetMarginPct);

                      const marginBarWidth = Math.max(
                        0,
                        Math.min(100, (item.simulatedMarginPct / 40) * 100)
                      );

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
                                  {item.stock}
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
                                ({item.simulatedDailySales}/hr)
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
                                title="Klik buat edit harga jual"
                                className="cursor-pointer rounded-xl border border-dashed border-sky-300 bg-white/75 px-2.5 py-1 font-bold text-[#0C2340] transition hover:border-sky-500 hover:bg-white"
                              >
                                {formatRupiah(item.sellingPrice)}
                              </button>
                            )}
                          </td>

                          <td className="px-3 py-3.5 font-mono-num">
                            <div
                              className={`font-bold ${
                                item.simulatedMarginPct < 5 || item.profitPerUnit <= 0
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
                                  item.simulatedMarginPct < 5 || item.profitPerUnit <= 0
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
                              <span className="text-[11px] text-sky-900/45">
                                {item.simulatedMarginPct <= 2 ? 'Naikkan harga' : 'Aman'}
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
                                title="Hapus barang"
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
                          className="py-10 text-center text-xs font-medium text-sky-900/60"
                        >
                          Belum ada barang yang cocok sama filter ini.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Catatan Saran Langkah */}
            <section className="glass-panel rounded-3xl p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-extrabold text-[#0C2340]">
                    Catatan Saran Langkah
                  </h2>
                  <p className="mt-0.5 text-xs text-sky-900/70">
                    {brief?.source === 'gemini'
                      ? 'Dirangkum oleh Gemini berdasarkan simulasi yang lagi kamu mainkan.'
                      : 'Ringkasan santai langkah aman berdasarkan kondisi simulasi saat ini.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateBrief}
                  disabled={analyzingBrief || !result}
                  className="glass-pill-btn cursor-pointer self-start rounded-full px-4 py-2 text-xs font-bold text-white transition active:scale-95 disabled:opacity-50 sm:self-auto"
                >
                  {analyzingBrief
                    ? 'Merangkum...'
                    : brief
                    ? 'Perbarui Catatan'
                    : 'Buat Catatan Saran'}
                </button>
              </div>

              {brief && (
                <div className="mt-4 space-y-3 rounded-2xl border border-white/90 bg-white/70 p-4">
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
                        <div className="mt-0.5 text-xs text-sky-900/70">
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
                        {isActive ? 'Dipakai' : 'Coba'}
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
                  {activePresetId === 'custom' ? 'Mode Bebas' : 'Preset'}
                </span>
              </div>

              {/* Perubahan Harga Modal */}
              <div className="rounded-2xl border border-white/90 bg-white/65 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-sky-950">Harga Modal</span>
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
                    } as React.CSSProperties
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
                  <span className="text-sky-950">Permintaan Pembeli</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setDemandShiftPct((v) => Math.max(-99, v - 1));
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
                  min={-99}
                  max={100}
                  step={1}
                  value={demandShiftPct}
                  onChange={(e) => {
                    setActivePresetId('custom');
                    setDemandShiftPct(Number(e.target.value));
                  }}
                  style={
                    {
                      background: buildBipolarTrack(demandShiftPct, -99, 100, demandColor),
                      '--thumb-color': demandColor,
                    } as React.CSSProperties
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

              {/* Target Margin Aman */}
              <div className="rounded-2xl border border-white/90 bg-white/65 p-3.5">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-sky-950">Target Margin</span>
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
                        setTargetMarginPct((v) => Math.min(99, v + 1));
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
                  max={99}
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
                    } as React.CSSProperties
                  }
                  className="mg-slider mt-3 w-full"
                />

                <div className="mt-1.5 flex justify-between font-mono-num text-[10px] text-sky-900/60">
                  <span>0%</span>
                  <span>15%</span>
                  <span>99%</span>
                </div>
              </div>

              {/* Modal Belanja Restock */}
              <div className="rounded-2xl border border-white/90 bg-white/65 p-3.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-sky-950">
                    Modal Belanja Restock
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
