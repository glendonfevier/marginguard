'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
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

type ActiveTab = 'overview' | 'inventory' | 'restock';

interface DecisionBrief {
  headline: string;
  urgencyLevel: 'STABIL' | 'WASPADA' | 'KRITIS';
  topActions: string[];
  budgetNote: string;
  source: 'gemini' | 'fallback';
}

const getCategoryBadgeStyle = (category: string) => {
  switch (category) {
    case 'Sembako':
      return 'bg-sky-100 text-sky-900 border-sky-200';
    case 'Protein':
      return 'bg-rose-100 text-rose-900 border-rose-200';
    case 'Minuman':
      return 'bg-cyan-100 text-cyan-900 border-cyan-200';
    case 'Bahan Kue':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    default:
      return 'bg-violet-100 text-violet-900 border-violet-200';
  }
};

// Interpolasi warna HEX secara mulus per 1%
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

// Otomatis memilih teks putih/gelap agar selalu kontras dengan warna kapsul
function getContrastText(hex: string): string {
  const c = parseInt(hex.slice(1), 16);
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#0F172A' : '#FFFFFF';
}

// Perubahan Harga Modal (-99% s/d +100%): Hitam hanya di 0%, cepat keluar dalam 5%
function getCostShockColor(val: number): string {
  if (val === 0) return '#0F172A';
  if (val < 0) {
    const abs = Math.abs(val);
    if (abs <= 5) return interpolateHex('#0F172A', '#065F46', abs / 5);
    if (abs <= 45) return interpolateHex('#065F46', '#10B981', (abs - 5) / 40);
    return interpolateHex('#10B981', '#0284C7', (abs - 45) / 54);
  }
  if (val <= 5) return interpolateHex('#0F172A', '#EAB308', val / 5);
  if (val <= 35) return interpolateHex('#EAB308', '#EA580C', (val - 5) / 30);
  if (val <= 70) return interpolateHex('#EA580C', '#DC2626', (val - 35) / 35);
  return interpolateHex('#DC2626', '#7F1D1D', (val - 70) / 30);
}

// Pergeseran Permintaan (-99% s/d +100%): Hitam hanya di 0%, cepat keluar dalam 5%
function getDemandShiftColor(val: number): string {
  if (val === 0) return '#0F172A';
  if (val < 0) {
    const abs = Math.abs(val);
    if (abs <= 5) return interpolateHex('#0F172A', '#EAB308', abs / 5);
    if (abs <= 35) return interpolateHex('#EAB308', '#EA580C', (abs - 5) / 30);
    if (abs <= 70) return interpolateHex('#EA580C', '#DC2626', (abs - 35) / 35);
    return interpolateHex('#DC2626', '#7F1D1D', (abs - 70) / 29);
  }
  if (val <= 5) return interpolateHex('#0F172A', '#065F46', val / 5);
  if (val <= 45) return interpolateHex('#065F46', '#10B981', (val - 5) / 40);
  return interpolateHex('#10B981', '#0284C7', (val - 45) / 55);
}

// Target Margin Aman (0% s/d 99%): Hitam di 0% -> cepat ke Hijau Tua -> Hijau Cerah -> Biru
function getTargetMarginColor(val: number): string {
  if (val === 0) return '#0F172A';
  if (val <= 5) return interpolateHex('#0F172A', '#065F46', val / 5);
  if (val <= 45) return interpolateHex('#065F46', '#10B981', (val - 5) / 40);
  return interpolateHex('#10B981', '#0284C7', (val - 45) / 54);
}

// Gradient track yang tumbuh dari titik 0% ke arah kiri atau kanan
function buildBipolarTrack(val: number, min: number, max: number, activeColor: string): string {
  const zeroPct = ((0 - min) / (max - min)) * 100;
  const valPct = ((val - min) / (max - min)) * 100;
  const base = '#CBD5E1';
  if (val === 0) {
    return base;
  }
  if (val > 0) {
    return `linear-gradient(to right, ${base} 0%, ${base} ${zeroPct}%, ${activeColor} ${zeroPct}%, ${activeColor} ${valPct}%, ${base} ${valPct}%, ${base} 100%)`;
  }
  return `linear-gradient(to right, ${base} 0%, ${base} ${valPct}%, ${activeColor} ${valPct}%, ${activeColor} ${zeroPct}%, ${base} ${zeroPct}%, ${base} 100%)`;
}

export default function MarginGuardPage() {
  const [items, setItems] = useState<StoreItem[]>([]);
  const [presets, setPresets] = useState<ScenarioPreset[]>([]);
  const [activePresetId, setActivePresetId] = useState<string>('baseline');
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [costShockPct, setCostShockPct] = useState<number>(0);
  const [demandShiftPct, setDemandShiftPct] = useState<number>(0);
  const [targetMarginPct, setTargetMarginPct] = useState<number>(15);
  const [restockBudget, setRestockBudget] = useState<number>(1500000);

  const [result, setResult] = useState<SimulationResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // State Decision Brief (Gemini Structured Analysis)
  const [brief, setBrief] = useState<DecisionBrief | null>(null);
  const [analyzingBrief, setAnalyzingBrief] = useState<boolean>(false);

  // State form tambah barang
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('Sembako');
  const [newCost, setNewCost] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newStock, setNewStock] = useState('');
  const [newSales, setNewSales] = useState('');

  useEffect(() => {
    async function loadInitial() {
      try {
        const res = await fetch('/api/presets');
        const data = await res.json();
        setItems(data.items);
        setPresets(data.presets);
      } catch {
        setErrorMsg('Gagal memuat data awal dari server.');
      }
    }
    loadInitial();
  }, []);

  const executeSimulation = useCallback(async () => {
    if (items.length === 0) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items,
          costShockPct,
          demandShiftPct,
          targetMarginPct,
          restockBudget,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Terjadi kesalahan simulasi.');
      } else {
        setResult(data);
        setBrief(null);
      }
    } catch {
      setErrorMsg('Koneksi ke API simulasi terputus.');
    } finally {
      setLoading(false);
    }
  }, [items, costShockPct, demandShiftPct, targetMarginPct, restockBudget]);

  useEffect(() => {
    const timer = setTimeout(() => {
      executeSimulation();
    }, 140);
    return () => clearTimeout(timer);
  }, [executeSimulation]);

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

  const handleApplyRecommendedPrice = (itemId: string, recommendedPrice: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === itemId ? { ...item, sellingPrice: recommendedPrice } : item
      )
    );
  };

  const handleApplyAllRecommendedPrices = () => {
    if (!result) return;
    const priceMap = new Map(
      result.evaluatedItems.map((i) => [i.id, Math.max(i.sellingPrice, i.recommendedPrice)])
    );
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        sellingPrice: priceMap.get(item.id) ?? item.sellingPrice,
      }))
    );
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    const cost = Number(newCost);
    const price = Number(newPrice);
    const stock = Number(newStock);
    const sales = Number(newSales);

    if (!newName.trim() || cost <= 0 || price <= 0 || stock < 0 || sales <= 0) {
      setErrorMsg('Pastikan semua field barang baru terisi dengan angka valid.');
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
  };

  const handleDeleteItem = (id: string) => {
    if (items.length <= 1) {
      setErrorMsg('Minimal harus ada 1 barang untuk disimulasikan.');
      return;
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const filteredItems = useMemo(() => {
    if (!result) return [];
    const q = searchQuery.trim().toLowerCase();
    return result.evaluatedItems.filter((item) => {
      const matchesSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (activeTab === 'restock') {
        return item.recommendedRestockQty > 0 || item.riskStatus !== 'HEALTHY';
      }
      return true;
    });
  }, [result, searchQuery, activeTab]);

  const healthyCount = useMemo(() => {
    if (!result) return 0;
    return result.evaluatedItems.filter((i) => i.riskStatus === 'HEALTHY').length;
  }, [result]);

  const activePreset = presets.find((p) => p.id === activePresetId);

  const urgentCount = result
    ? result.summary.criticalItemsCount + result.summary.lowRunwayItemsCount
    : 0;

  const budgetUsagePct = useMemo(() => {
    if (!result || restockBudget <= 0) return 0;
    return Math.min(100, Math.round((result.summary.budgetAllocated / restockBudget) * 100));
  }, [result, restockBudget]);

  // Pratinjau margin langsung saat mengetik Modal & Harga Jual di form Tambah Item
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

  // Warna dinamis real-time untuk ketiga slider
  const costColor = getCostShockColor(costShockPct);
  const demandColor = getDemandShiftColor(demandShiftPct);
  const marginColor = getTargetMarginColor(targetMarginPct);
  const marginFillPct = (targetMarginPct / 99) * 100;

  return (
    <div className="flex min-h-screen w-full flex-col bg-[#F3F6FA] text-[#0F172A] lg:flex-row">
      {/* Full-Height Dark Navigation Sidebar */}
      <aside className="flex items-center justify-between border-b border-slate-800 bg-[#0B1221] px-5 py-3.5 text-white lg:sticky lg:top-0 lg:h-screen lg:w-[80px] lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r lg:px-0 lg:py-6">
        <div className="flex items-center gap-3 lg:flex-col">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 text-lg font-black tracking-tight text-slate-950 shadow-[0_0_20px_rgba(16,185,129,0.35)]">
            MG
          </div>
          <span className="text-sm font-bold tracking-tight text-white lg:hidden">
            MarginGuard
          </span>
        </div>

        <nav className="flex items-center gap-2.5 lg:flex-col lg:gap-4">
          <button
            onClick={() => setActiveTab('overview')}
            title="Dashboard Simulasi"
            className={`group relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-2xl transition-all duration-200 active:scale-90 ${
              activeTab === 'overview'
                ? 'bg-gradient-to-br from-emerald-400 to-teal-400 text-slate-950 shadow-md shadow-emerald-950/40'
                : 'text-slate-400 hover:bg-slate-800/90 hover:text-white'
            }`}
          >
            <svg
              className="h-5 w-5 transition-transform duration-200 group-hover:scale-110"
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <rect x="3" y="3" width="8" height="8" rx="2.5" />
              <rect x="13" y="3" width="8" height="8" rx="2.5" />
              <rect x="3" y="13" width="8" height="8" rx="2.5" />
              <rect x="13" y="13" width="8" height="8" rx="2.5" />
            </svg>
          </button>

          <button
            onClick={() => setActiveTab('restock')}
            title="Prioritas & Aksi Mendesak"
            className={`group relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-2xl transition-all duration-200 active:scale-90 ${
              activeTab === 'restock'
                ? 'bg-gradient-to-br from-amber-400 to-orange-400 text-slate-950 shadow-md shadow-amber-950/40'
                : 'text-slate-400 hover:bg-slate-800/90 hover:text-white'
            }`}
          >
            <svg
              className="h-5 w-5 transition-transform duration-200 group-hover:scale-110"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
              />
            </svg>
            {urgentCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-extrabold text-white ring-2 ring-[#0B1221]">
                {urgentCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setActiveTab('inventory')}
            title="Kelola & Tambah Barang"
            className={`group relative flex h-11 w-11 cursor-pointer items-center justify-center rounded-2xl transition-all duration-200 active:scale-90 ${
              activeTab === 'inventory'
                ? 'bg-gradient-to-br from-sky-400 to-indigo-400 text-slate-950 shadow-md shadow-indigo-950/40'
                : 'text-slate-400 hover:bg-slate-800/90 hover:text-white'
            }`}
          >
            <svg
              className="h-5 w-5 transition-transform duration-200 group-hover:scale-110"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z"
              />
            </svg>
          </button>
        </nav>

        <button
          onClick={() => {
            const baseline = presets.find((p) => p.id === 'baseline');
            if (baseline) applyPreset(baseline);
          }}
          title="Reset Simulasi ke Kondisi Normal"
          className="group hidden h-11 w-11 cursor-pointer items-center justify-center rounded-2xl border border-slate-700/80 bg-slate-800/60 text-slate-300 transition-all duration-200 hover:border-emerald-400/60 hover:bg-slate-800 hover:text-emerald-300 active:scale-90 lg:flex"
        >
          <svg
            className="h-5 w-5 transition-transform duration-300 group-hover:-rotate-180"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99"
            />
          </svg>
        </button>
      </aside>

      {/* Full-Width Main Workspace */}
      <div className="flex-1 px-4 py-5 sm:px-7 lg:px-9 lg:py-7">
        {/* Top Bar */}
        <header className="flex flex-col justify-between gap-4 border-b border-slate-200/90 pb-5 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-[#0F172A] sm:text-[28px]">
                MarginGuard
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-300 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-900">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
                Resilience Simulator
              </span>
            </div>
            <p className="mt-1 text-sm font-medium text-slate-600">
              Simulasi ketahanan margin, umur stok, dan alokasi belanja ulang saat gejolak harga.
            </p>
          </div>

          {/* Interactive Search Input Box */}
          <div className="flex items-center gap-3">
            <div className="group relative w-full transition-all duration-300 sm:w-80 sm:focus-within:w-96">
              <svg
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-all duration-200 group-hover:text-teal-600 group-focus-within:scale-110 group-focus-within:text-teal-600"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"
                />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari barang atau kategori..."
                className="w-full rounded-full border border-slate-300 bg-white py-2.5 pl-10 pr-24 text-sm font-medium text-[#0F172A] placeholder-slate-400 shadow-2xs transition-all duration-200 hover:border-teal-400 hover:shadow-sm focus:border-teal-600 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
              />
              {searchQuery ? (
                <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                  <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-extrabold text-teal-800 tabular-nums">
                    {filteredItems.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600 transition-all duration-150 hover:scale-105 hover:bg-rose-100 hover:text-rose-700 active:scale-90"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-400 transition-colors group-focus-within:border-teal-200 group-focus-within:bg-teal-50 group-focus-within:text-teal-700">
                  Filter
                </span>
              )}
            </div>
          </div>
        </header>

        {errorMsg && (
          <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-900 shadow-2xs">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="cursor-pointer rounded-lg px-2 py-0.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Full-Width Responsive Grid */}
        <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* LEFT / MAIN COLUMN */}
          <div className="space-y-6 xl:col-span-8">
            {/* Row 1: 2 Colorful Hero KPI Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Hero Card 1: Margin (Deep Emerald-Teal) */}
              <div className="relative flex flex-col justify-between overflow-hidden rounded-[22px] border border-emerald-800/30 bg-gradient-to-br from-[#064E3B] via-[#0F3D3E] to-[#0B252C] p-6 text-white shadow-md shadow-teal-950/10">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/30 bg-emerald-400/15 px-3 py-1 text-xs font-bold tracking-wide text-emerald-200">
                      Rata-rata Margin
                    </span>
                    <div className="mt-4 flex items-baseline gap-3 tabular-nums">
                      <span className="text-4xl font-black tracking-tight text-white">
                        {result ? `${result.summary.avgSimulatedMarginPct}%` : '—'}
                      </span>
                      {result && (
                        <span className="rounded-md bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-100">
                          awal {result.summary.avgBaselineMarginPct}%
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={handleApplyAllRecommendedPrices}
                    title="Sesuaikan semua harga jual ke target aman"
                    className="group flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-emerald-400 text-slate-950 shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:bg-emerald-300 hover:shadow-lg active:scale-90"
                  >
                    <span className="text-base font-black transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                      ↗
                    </span>
                  </button>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-white/15 pt-3.5 text-xs">
                  <span className="font-medium text-emerald-100/85 tabular-nums">
                    Target aman: <strong className="font-bold text-white">{targetMarginPct}%</strong>
                  </span>
                  <button
                    onClick={handleApplyAllRecommendedPrices}
                    className="cursor-pointer rounded-full bg-white px-3.5 py-1.5 text-xs font-extrabold text-slate-950 shadow-2xs transition-all duration-200 hover:bg-emerald-300 active:scale-95"
                  >
                    Amankan Semua Harga
                  </button>
                </div>
              </div>

              {/* Hero Card 2: Estimasi Laba (Warm Amber-Gold) */}
              <div className="relative flex flex-col justify-between rounded-[22px] border border-amber-300 bg-gradient-to-br from-[#FFFBEB] via-[#FEF3C7] to-[#FDE68A]/75 p-6 text-[#0F172A] shadow-2xs">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="inline-block rounded-full border border-amber-400/70 bg-white px-3 py-1 text-xs font-bold text-amber-950 shadow-2xs">
                      Estimasi Laba / Hari
                    </span>
                    <div className="mt-4 tabular-nums">
                      <span className="text-3xl font-black tracking-tight text-[#0F172A] sm:text-4xl">
                        {result ? formatRupiah(result.summary.projectedDailyProfit) : '—'}
                      </span>
                    </div>
                  </div>
                  <span className="rounded-full bg-amber-950 px-3 py-1 text-xs font-extrabold text-amber-300 tabular-nums shadow-2xs">
                    {items.length} SKU
                  </span>
                </div>

                <div className="mt-5 space-y-2 border-t border-amber-900/15 pt-3.5 text-xs">
                  <div className="flex items-center justify-between text-amber-950 tabular-nums">
                    <span>
                      Terpakai Restock:{' '}
                      <strong className="font-extrabold">
                        {result ? formatRupiah(result.summary.budgetAllocated) : 'Rp0'}
                      </strong>
                    </span>
                    <span>
                      Sisa:{' '}
                      <strong className="font-extrabold">
                        {result ? formatRupiah(result.summary.budgetRemaining) : 'Rp0'}
                      </strong>
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-amber-950/15">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-600 to-orange-600 transition-all duration-300"
                      style={{ width: `${budgetUsagePct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Row 2: 3 Semantic Status Cards */}
            <div>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-extrabold text-[#0F172A] tabular-nums">
                  Status Ketahanan Stok ({items.length})
                </h2>
                {loading ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-bold text-teal-900">
                    <span className="h-2 w-2 animate-ping rounded-full bg-teal-600" />
                    Memperbarui...
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Simulasi real-time
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('restock')}
                  className="group flex cursor-pointer items-center justify-between rounded-[20px] border border-rose-200 bg-gradient-to-br from-rose-50 to-pink-50/70 p-4 text-left shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-rose-400 hover:shadow-md active:scale-[0.98]"
                >
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wide text-rose-800">
                      Margin Kritis
                    </p>
                    <p className="mt-1 text-2xl font-black text-rose-950 tabular-nums">
                      {result?.summary.criticalItemsCount ?? 0}
                    </p>
                  </div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-600 text-sm font-black text-white shadow-xs transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                    ↗
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('restock')}
                  className="group flex cursor-pointer items-center justify-between rounded-[20px] border border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50/70 p-4 text-left shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-400 hover:shadow-md active:scale-[0.98]"
                >
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wide text-amber-800">
                      Stok &lt; 3.5 Hari
                    </p>
                    <p className="mt-1 text-2xl font-black text-amber-950 tabular-nums">
                      {result?.summary.lowRunwayItemsCount ?? 0}
                    </p>
                  </div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500 text-sm font-black text-slate-950 shadow-xs transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                    ↗
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('overview')}
                  className="group flex cursor-pointer items-center justify-between rounded-[20px] border border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50/70 p-4 text-left shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md active:scale-[0.98]"
                >
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
                      Kondisi Aman
                    </p>
                    <p className="mt-1 text-2xl font-black text-emerald-950 tabular-nums">
                      {healthyCount}
                    </p>
                  </div>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-sm font-black text-white shadow-xs transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                    ↗
                  </span>
                </button>
              </div>
            </div>

            {/* Row 3: Decision Brief Card */}
            <div className="rounded-[22px] border border-indigo-200/90 bg-gradient-to-r from-indigo-50/60 via-white to-violet-50/50 p-5 shadow-2xs sm:p-6">
              <div className="flex flex-col justify-between gap-3.5 sm:flex-row sm:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-extrabold text-[#0F172A]">
                      Ringkasan Keputusan Taktis
                    </h2>
                    <span className="rounded-full border border-indigo-200 bg-indigo-100/80 px-2.5 py-0.5 text-[11px] font-extrabold text-indigo-900">
                      {brief?.source === 'gemini' ? '✦ Gemini Brief' : 'Decision Engine'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-slate-600">
                    Menerjemahkan angka simulasi menjadi prioritas aksi operasional toko.
                  </p>
                </div>

                <button
                  onClick={handleGenerateBrief}
                  disabled={analyzingBrief || !result}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 self-start rounded-full bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-sm shadow-indigo-600/20 transition-all duration-200 hover:-translate-y-0.5 hover:bg-indigo-700 hover:shadow-md active:scale-95 disabled:pointer-events-none disabled:opacity-50 sm:self-auto"
                >
                  {analyzingBrief ? (
                    <>
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                      Menganalisis...
                    </>
                  ) : (
                    <>
                      <span>✦</span>
                      {brief ? 'Perbarui Analisis' : 'Buat Ringkasan Aksi'}
                    </>
                  )}
                </button>
              </div>

              {brief && (
                <div className="mt-4 space-y-3 rounded-2xl border border-indigo-100 bg-white/95 p-4 shadow-2xs">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-extrabold text-[#0F172A]">{brief.headline}</p>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-black tracking-wide ${
                        brief.urgencyLevel === 'KRITIS'
                          ? 'bg-rose-600 text-white'
                          : brief.urgencyLevel === 'WASPADA'
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {brief.urgencyLevel}
                    </span>
                  </div>

                  <ul className="space-y-2 text-xs font-medium text-slate-700">
                    {brief.topActions.map((action, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-extrabold text-white">
                          {idx + 1}
                        </span>
                        <span className="pt-0.5 leading-relaxed">{action}</span>
                      </li>
                    ))}
                  </ul>

                  {brief.budgetNote && (
                    <p className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 text-xs font-semibold text-indigo-950">
                      {brief.budgetNote}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Row 4: Full-Breathing Evaluation Table */}
            <div className="overflow-hidden rounded-[22px] border border-slate-200/90 bg-white p-5 shadow-2xs sm:p-6">
              <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-base font-extrabold text-[#0F172A]">
                    {activeTab === 'restock'
                      ? 'Daftar Item Prioritas & Mendesak'
                      : 'Analisis Ketahanan per Barang'}
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-slate-600">
                    Klik tombol harga saran untuk langsung memulihkan margin barang kritis.
                  </p>
                </div>

                <div className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 p-1 text-xs">
                  <button
                    onClick={() => setActiveTab('overview')}
                    className={`cursor-pointer rounded-full px-3.5 py-1.5 font-extrabold transition-all duration-200 active:scale-95 tabular-nums ${
                      activeTab === 'overview'
                        ? 'bg-[#0F172A] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    Semua ({result?.evaluatedItems.length ?? 0})
                  </button>
                  <button
                    onClick={() => setActiveTab('restock')}
                    className={`cursor-pointer rounded-full px-3.5 py-1.5 font-extrabold transition-all duration-200 active:scale-95 ${
                      activeTab === 'restock'
                        ? 'bg-[#0F172A] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    Perlu Aksi
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-slate-100/90">
                    <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                      <th className="py-3 pl-4 pr-3">Barang</th>
                      <th className="px-3 py-3">Modal</th>
                      <th className="px-3 py-3">Jual &amp; Margin</th>
                      <th className="px-3 py-3">Runway</th>
                      <th className="px-3 py-3">Status</th>
                      <th className="px-3 py-3">Saran Restock</th>
                      <th className="sticky right-0 bg-slate-100/95 py-3 pl-3 pr-4 text-right shadow-[-6px_0_12px_-6px_rgba(15,23,42,0.1)]">
                        Aksi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 bg-white">
                    {filteredItems.map((item) => (
                      <tr
                        key={item.id}
                        className="group transition-colors hover:bg-slate-50/90"
                      >
                        <td className="py-3.5 pl-4 pr-3">
                          <div className="font-extrabold text-[#0F172A]">{item.name}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 tabular-nums">
                            <span
                              className={`rounded-md border px-1.5 py-0.2 text-[10px] font-bold ${getCategoryBadgeStyle(
                                item.category
                              )}`}
                            >
                              {item.category}
                            </span>
                            <span>
                              {item.stock} unit ({item.simulatedDailySales}/hr)
                            </span>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 tabular-nums">
                          <div className="font-bold text-[#0F172A]">
                            {formatRupiah(item.simulatedCost)}
                          </div>
                          <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                            Histori{' '}
                            <span
                              className={
                                item.historicalChangePct > 0
                                  ? 'font-bold text-rose-600'
                                  : item.historicalChangePct < 0
                                  ? 'font-bold text-emerald-700'
                                  : 'font-semibold text-slate-600'
                              }
                            >
                              {item.historicalChangePct > 0
                                ? `+${item.historicalChangePct}%`
                                : `${item.historicalChangePct}%`}
                            </span>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 tabular-nums">
                          <div className="font-bold text-[#0F172A]">
                            {formatRupiah(item.sellingPrice)}
                          </div>
                          <div
                            className={`mt-0.5 text-[11px] font-extrabold ${
                              item.simulatedMarginPct < 5
                                ? 'text-rose-600'
                                : item.simulatedMarginPct < targetMarginPct
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                            }`}
                          >
                            {item.simulatedMarginPct}% ({formatRupiah(item.profitPerUnit)})
                          </div>
                        </td>

                        <td className="px-3 py-3.5 tabular-nums">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-xs font-extrabold ${
                              item.runwayDays <= 3.5
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-slate-100 text-slate-800'
                            }`}
                          >
                            {item.runwayDays} hr
                          </span>
                        </td>

                        <td className="px-3 py-3.5">
                          {item.riskStatus === 'CRITICAL_MARGIN' && (
                            <span className="inline-block whitespace-nowrap rounded-full border border-rose-300 bg-rose-100 px-2.5 py-1 text-[11px] font-extrabold text-rose-900">
                              Margin Kritis
                            </span>
                          )}
                          {item.riskStatus === 'LOW_RUNWAY' && (
                            <span className="inline-block whitespace-nowrap rounded-full border border-amber-300 bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-950">
                              Segera Restock
                            </span>
                          )}
                          {item.riskStatus === 'HEALTHY' && (
                            <span className="inline-block whitespace-nowrap rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-1 text-[11px] font-extrabold text-emerald-900">
                              Aman
                            </span>
                          )}
                        </td>

                        <td className="px-3 py-3.5 tabular-nums">
                          {item.recommendedRestockQty > 0 ? (
                            <div>
                              <span className="font-extrabold text-[#0F172A]">
                                +{item.recommendedRestockQty} unit
                              </span>
                              <div className="mt-0.5 text-[11px] font-medium text-slate-600">
                                {formatRupiah(item.estimatedRestockCost)}
                              </div>
                            </div>
                          ) : (
                            <span className="whitespace-nowrap text-[11px] font-semibold text-slate-400">
                              {item.simulatedMarginPct <= 2 ? 'Naikkan harga dulu' : '—'}
                            </span>
                          )}
                        </td>

                        <td className="sticky right-0 bg-white py-3.5 pl-3 pr-4 text-right shadow-[-6px_0_12px_-6px_rgba(15,23,42,0.1)] group-hover:bg-slate-50">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {item.sellingPrice < item.recommendedPrice && (
                              <button
                                onClick={() =>
                                  handleApplyRecommendedPrice(item.id, item.recommendedPrice)
                                }
                                className="cursor-pointer whitespace-nowrap rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:bg-emerald-700 hover:shadow-sm active:scale-95 tabular-nums"
                              >
                                Set {formatRupiah(item.recommendedPrice)}
                              </button>
                            )}
                            <button
                              onClick={() => handleDeleteItem(item.id)}
                              className="cursor-pointer rounded-full border border-slate-200 bg-white p-1.5 text-xs font-bold text-slate-500 transition-all duration-150 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 active:scale-90"
                              title="Hapus item"
                            >
                              ✕
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}

                    {filteredItems.length === 0 && (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-8 text-center text-xs font-semibold text-slate-500"
                        >
                          Tidak ada barang yang cocok dengan filter atau pencarian saat ini.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* RIGHT / CONTROL COLUMN */}
          <div className="space-y-6 xl:col-span-4">
            {/* Kotak 1: Skenario Guncangan (Tinted Soft Sky-Blue Card) */}
            <div className="rounded-[22px] border border-sky-200/90 bg-gradient-to-br from-sky-50/90 via-white to-blue-50/60 p-6 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                  <h2 className="text-base font-extrabold text-[#0F172A]">Skenario Guncangan</h2>
                </div>
                <span className="rounded-full border border-sky-200 bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-900">
                  1-Klik Preset
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                {presets.map((preset) => {
                  const isActive = activePresetId === preset.id;
                  const accentDot =
                    preset.costShockPct >= 25
                      ? 'bg-rose-500'
                      : preset.costShockPct > 0
                      ? 'bg-amber-500'
                      : 'bg-emerald-500';

                  return (
                    <button
                      key={preset.id}
                      onClick={() => applyPreset(preset)}
                      className={`group flex w-full cursor-pointer items-center justify-between rounded-2xl border px-4 py-3.5 text-left transition-all duration-200 active:scale-[0.98] ${
                        isActive
                          ? 'border-[#0F172A] bg-[#0F172A] text-white shadow-md shadow-slate-900/15'
                          : 'border-sky-200/80 bg-white/90 text-[#0F172A] hover:-translate-y-0.5 hover:border-sky-400 hover:bg-white hover:shadow-sm'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-2 text-sm font-extrabold">
                          <span className={`h-2 w-2 rounded-full ${accentDot}`} />
                          {preset.label}
                        </div>
                        <div
                          className={`mt-1 text-xs leading-relaxed ${
                            isActive ? 'text-slate-300' : 'text-slate-600'
                          }`}
                        >
                          {preset.description}
                        </div>
                      </div>
                      <span
                        className={`ml-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-black transition-transform duration-200 ${
                          isActive
                            ? 'bg-emerald-400 text-slate-950'
                            : 'border border-sky-200 bg-sky-50 text-sky-900 group-hover:translate-x-0.5 group-hover:border-sky-400 group-hover:bg-sky-100'
                        }`}
                      >
                        {isActive ? '✓' : '→'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activePresetId === 'custom' && (
                <p className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/90 px-3 py-2 text-xs font-semibold text-indigo-900">
                  Mode kustom aktif berdasarkan pengaturan slider di bawah.
                </p>
              )}
            </div>

            {/* Kotak 2: Tuas Simulasi Manual (Tinted Soft Violet-Indigo Card) */}
            <div className="space-y-4 rounded-[22px] border border-violet-200/90 bg-gradient-to-br from-violet-50/85 via-white to-indigo-50/60 p-6 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-violet-600" />
                  <h2 className="text-base font-extrabold text-[#0F172A]">Tuas Simulasi Manual</h2>
                </div>
                <span className="rounded-full border border-violet-200 bg-violet-100 px-2.5 py-0.5 text-[11px] font-bold text-violet-900">
                  Presisi 1%
                </span>
              </div>

              {/* Slider 1: Perubahan Harga Modal (-99% s/d +100%) */}
              <div className="rounded-2xl border border-violet-100 bg-white/85 p-3.5 shadow-2xs transition-colors hover:border-violet-300 hover:bg-white">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-700">Perubahan Harga Modal</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setCostShockPct((v) => Math.max(-99, v - 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-extrabold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 active:scale-90"
                      title="Kurangi 1%"
                    >
                      -
                    </button>
                    <span
                      style={{
                        backgroundColor: costColor,
                        color: getContrastText(costColor),
                      }}
                      className="min-w-[64px] rounded-full px-2.5 py-0.5 text-center font-extrabold shadow-2xs transition-colors duration-150 tabular-nums"
                    >
                      {costShockPct > 0 ? `+${costShockPct}%` : `${costShockPct}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setCostShockPct((v) => Math.min(100, v + 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-extrabold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 active:scale-90"
                      title="Tambah 1%"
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
                <div className="relative mt-1.5 flex justify-between text-[11px] font-semibold tabular-nums">
                  <span className="text-sky-700">Turun -99%</span>
                  <span className="absolute left-[49.75%] -translate-x-1/2 font-bold text-slate-900">
                    0%
                  </span>
                  <span className="text-rose-800">Naik +100%</span>
                </div>
              </div>

              {/* Slider 2: Pergeseran Permintaan (-99% s/d +100%) */}
              <div className="rounded-2xl border border-violet-100 bg-white/85 p-3.5 shadow-2xs transition-colors hover:border-violet-300 hover:bg-white">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-700">Pergeseran Permintaan</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setDemandShiftPct((v) => Math.max(-99, v - 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-extrabold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 active:scale-90"
                      title="Kurangi 1%"
                    >
                      -
                    </button>
                    <span
                      style={{
                        backgroundColor: demandColor,
                        color: getContrastText(demandColor),
                      }}
                      className="min-w-[64px] rounded-full px-2.5 py-0.5 text-center font-extrabold shadow-2xs transition-colors duration-150 tabular-nums"
                    >
                      {demandShiftPct > 0 ? `+${demandShiftPct}%` : `${demandShiftPct}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setDemandShiftPct((v) => Math.min(100, v + 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-extrabold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 active:scale-90"
                      title="Tambah 1%"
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
                <div className="relative mt-1.5 flex justify-between text-[11px] font-semibold tabular-nums">
                  <span className="text-rose-800">Sepi -99%</span>
                  <span className="absolute left-[49.75%] -translate-x-1/2 font-bold text-slate-900">
                    0%
                  </span>
                  <span className="text-sky-700">Ramai +100%</span>
                </div>
              </div>

              {/* Slider 3: Target Margin Aman (0% s/d 99% — Hitam -> Hijau -> Biru) */}
              <div className="rounded-2xl border border-violet-100 bg-white/85 p-3.5 shadow-2xs transition-colors hover:border-violet-300 hover:bg-white">
                <div className="flex items-center justify-between text-xs font-bold">
                  <span className="text-slate-700">Target Margin Aman</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setTargetMarginPct((v) => Math.max(0, v - 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-extrabold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 active:scale-90"
                      title="Kurangi 1%"
                    >
                      -
                    </button>
                    <span
                      style={{
                        backgroundColor: marginColor,
                        color: getContrastText(marginColor),
                      }}
                      className="min-w-[64px] rounded-full px-2.5 py-0.5 text-center font-extrabold shadow-2xs transition-colors duration-150 tabular-nums"
                    >
                      {targetMarginPct}%
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePresetId('custom');
                        setTargetMarginPct((v) => Math.min(99, v + 1));
                      }}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-extrabold text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 active:scale-90"
                      title="Tambah 1%"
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
                      background: `linear-gradient(to right, ${marginColor} 0%, ${marginColor} ${marginFillPct}%, #CBD5E1 ${marginFillPct}%, #CBD5E1 100%)`,
                      '--thumb-color': marginColor,
                    } as React.CSSProperties
                  }
                  className="mg-slider mt-3 w-full"
                />
                <div className="relative mt-1.5 flex justify-between text-[11px] font-semibold tabular-nums">
                  <span className="font-bold text-slate-900">0%</span>
                  <span className="absolute left-[15.15%] -translate-x-1/2 text-emerald-800">
                    15% (Standar)
                  </span>
                  <span className="text-sky-700">99%</span>
                </div>
              </div>

              {/* Input Modal Belanja Restock */}
              <div className="rounded-2xl border border-violet-100 bg-white/85 p-3.5 shadow-2xs transition-colors hover:border-violet-300 hover:bg-white">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700">
                    Modal Belanja Restock (Rp)
                  </label>
                  <span className="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-extrabold text-violet-900 tabular-nums">
                    {formatRupiah(restockBudget)}
                  </span>
                </div>
                <div className="group relative mt-2">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-extrabold text-slate-400 transition-colors group-focus-within:text-violet-700">
                    Rp
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={restockBudget}
                    onChange={(e) => {
                      setActivePresetId('custom');
                      setRestockBudget(Math.max(0, Number(e.target.value)));
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50/70 py-2.5 pl-9 pr-3.5 text-sm font-extrabold text-[#0F172A] tabular-nums transition-all duration-200 hover:border-violet-400 hover:bg-white focus:border-violet-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-violet-500/15"
                  />
                </div>
                {activePreset && (
                  <p className="mt-1.5 text-[11px] font-medium text-slate-500">
                    Aktif: <span className="font-bold text-violet-950">{activePreset.label}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Kotak 3: Tambah Item Toko (Interactive Form Inputs) */}
            <div
              className={`rounded-[22px] border p-6 transition-all duration-300 ${
                activeTab === 'inventory'
                  ? 'border-teal-600 bg-gradient-to-br from-teal-50 via-emerald-50/70 to-white ring-4 ring-teal-500/15'
                  : 'border-teal-200/90 bg-gradient-to-br from-teal-50/85 via-emerald-50/45 to-white shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-teal-600" />
                  <h2 className="text-base font-extrabold text-[#0F172A]">Tambah Item Toko</h2>
                </div>
                <span className="rounded-full border border-teal-200 bg-teal-100 px-2.5 py-0.5 text-[11px] font-bold text-teal-900">
                  SKU Baru
                </span>
              </div>
              <p className="mt-1 text-xs font-medium text-slate-600">
                Masukkan barang dagangan atau bahan baku baru ke simulasi.
              </p>

              <form onSubmit={handleAddItem} className="mt-4 space-y-3">
                {/* Input Nama Barang */}
                <div className="group relative">
                  <input
                    type="text"
                    placeholder="Nama barang (mis. Mie Instan Dus)"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white/95 px-3.5 py-2.5 pr-9 text-sm font-semibold text-[#0F172A] placeholder-slate-400 shadow-2xs transition-all duration-200 hover:border-teal-400 hover:bg-white hover:shadow-xs focus:-translate-y-0.5 focus:border-teal-600 focus:bg-white focus:shadow-md focus:shadow-teal-950/5 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
                  />
                  {newName && (
                    <button
                      type="button"
                      onClick={() => setNewName('')}
                      tabIndex={-1}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-full p-1 text-xs font-bold text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                    >
                      ✕
                    </button>
                  )}
                </div>

                {/* Kategori & Stok */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="relative">
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="w-full cursor-pointer rounded-xl border border-slate-300 bg-white/95 px-3 py-2.5 text-sm font-bold text-[#0F172A] shadow-2xs transition-all duration-200 hover:border-teal-400 hover:bg-white hover:shadow-xs focus:-translate-y-0.5 focus:border-teal-600 focus:bg-white focus:shadow-md focus:shadow-teal-950/5 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
                    >
                      <option value="Sembako">Sembako</option>
                      <option value="Protein">Protein</option>
                      <option value="Minuman">Minuman</option>
                      <option value="Bahan Kue">Bahan Kue</option>
                      <option value="Lainnya">Lainnya</option>
                    </select>
                  </div>

                  <div className="group relative">
                    <input
                      type="number"
                      min={0}
                      placeholder="Stok"
                      value={newStock}
                      onChange={(e) => setNewStock(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white/95 py-2.5 pl-3.5 pr-11 text-sm font-semibold text-[#0F172A] placeholder-slate-400 shadow-2xs tabular-nums transition-all duration-200 hover:border-teal-400 hover:bg-white hover:shadow-xs focus:-translate-y-0.5 focus:border-teal-600 focus:bg-white focus:shadow-md focus:shadow-teal-950/5 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 transition-colors group-focus-within:text-teal-700">
                      unit
                    </span>
                  </div>
                </div>

                {/* Modal & Harga Jual */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="group relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-extrabold text-slate-400 transition-colors group-focus-within:text-teal-700">
                      Rp
                    </span>
                    <input
                      type="number"
                      min={1}
                      placeholder="Modal"
                      value={newCost}
                      onChange={(e) => setNewCost(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white/95 py-2.5 pl-8 pr-3 text-sm font-semibold text-[#0F172A] placeholder-slate-400 shadow-2xs tabular-nums transition-all duration-200 hover:border-teal-400 hover:bg-white hover:shadow-xs focus:-translate-y-0.5 focus:border-teal-600 focus:bg-white focus:shadow-md focus:shadow-teal-950/5 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
                    />
                  </div>

                  <div className="group relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-extrabold text-slate-400 transition-colors group-focus-within:text-teal-700">
                      Rp
                    </span>
                    <input
                      type="number"
                      min={1}
                      placeholder="Harga Jual"
                      value={newPrice}
                      onChange={(e) => setNewPrice(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white/95 py-2.5 pl-8 pr-3 text-sm font-semibold text-[#0F172A] placeholder-slate-400 shadow-2xs tabular-nums transition-all duration-200 hover:border-teal-400 hover:bg-white hover:shadow-xs focus:-translate-y-0.5 focus:border-teal-600 focus:bg-white focus:shadow-md focus:shadow-teal-950/5 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
                    />
                  </div>
                </div>

                {/* Rata-rata terjual / hari */}
                <div className="group relative">
                  <input
                    type="number"
                    min={1}
                    placeholder="Rata-rata terjual / hari"
                    value={newSales}
                    onChange={(e) => setNewSales(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white/95 py-2.5 pl-3.5 pr-16 text-sm font-semibold text-[#0F172A] placeholder-slate-400 shadow-2xs tabular-nums transition-all duration-200 hover:border-teal-400 hover:bg-white hover:shadow-xs focus:-translate-y-0.5 focus:border-teal-600 focus:bg-white focus:shadow-md focus:shadow-teal-950/5 focus:outline-none focus:ring-4 focus:ring-teal-500/15"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400 transition-colors group-focus-within:text-teal-700">
                    unit/hr
                  </span>
                </div>

                {/* Live Margin Preview Pill saat Modal & Harga Jual terisi */}
                {draftMarginPreview && (
                  <div
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-bold tabular-nums transition-all ${
                      draftMarginPreview.pct < 5
                        ? 'border-rose-200 bg-rose-50 text-rose-900'
                        : draftMarginPreview.pct < targetMarginPct
                        ? 'border-amber-200 bg-amber-50 text-amber-950'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    }`}
                  >
                    <span>Estimasi Margin Awal</span>
                    <span>
                      {draftMarginPreview.pct}% ({formatRupiah(draftMarginPreview.profit)}/unit)
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full cursor-pointer rounded-full bg-teal-700 py-3 text-sm font-extrabold text-white shadow-sm shadow-teal-900/15 transition-all duration-200 hover:-translate-y-0.5 hover:bg-teal-600 hover:shadow-md active:scale-[0.98]"
                >
                  + Masukkan ke Simulasi
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}