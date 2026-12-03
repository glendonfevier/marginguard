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
        setBrief(null); // Reset brief saat parameter berubah agar tetap sinkron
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

  return (
    <div className="min-h-screen bg-[#E6ECEA] p-2 text-[#181B1A] sm:p-5">
      <div className="mx-auto flex min-h-[calc(100vh-2.5rem)] max-w-[1400px] flex-col overflow-hidden rounded-[32px] bg-[#F7F8F7] shadow-[0_20px_60px_rgba(18,24,22,0.08)] lg:flex-row">
        {/* Slim Functional Rail */}
        <aside className="flex items-center justify-between border-b border-black/[0.06] bg-white px-5 py-3.5 lg:w-[84px] lg:flex-col lg:border-b-0 lg:border-r lg:px-0 lg:py-7">
          <div className="flex items-center gap-3 lg:flex-col">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#181B1A] text-lg font-extrabold tracking-tight text-white">
              M.
            </div>
            <span className="text-sm font-bold tracking-tight lg:hidden">MarginGuard</span>
          </div>

          <nav className="flex items-center gap-2 lg:flex-col lg:gap-4">
            <button
              onClick={() => setActiveTab('overview')}
              title="Dashboard Simulasi"
              className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
                activeTab === 'overview'
                  ? 'bg-[#181B1A] text-white shadow-sm'
                  : 'text-[#6A716E] hover:bg-[#EEF2F0] hover:text-[#181B1A]'
              }`}
            >
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                <rect x="3" y="3" width="8" height="8" rx="2.5" />
                <rect x="13" y="3" width="8" height="8" rx="2.5" />
                <rect x="3" y="13" width="8" height="8" rx="2.5" />
                <rect x="13" y="13" width="8" height="8" rx="2.5" />
              </svg>
            </button>

            <button
              onClick={() => setActiveTab('restock')}
              title="Prioritas & Aksi Mendesak"
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition ${
                activeTab === 'restock'
                  ? 'bg-[#181B1A] text-white shadow-sm'
                  : 'text-[#6A716E] hover:bg-[#EEF2F0] hover:text-[#181B1A]'
              }`}
            >
              <svg
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
                />
              </svg>
              {result &&
                result.summary.criticalItemsCount + result.summary.lowRunwayItemsCount > 0 && (
                  <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-rose-500" />
                )}
            </button>

            <button
              onClick={() => setActiveTab('inventory')}
              title="Kelola & Tambah Barang"
              className={`flex h-11 w-11 items-center justify-center rounded-full transition ${
                activeTab === 'inventory'
                  ? 'bg-[#181B1A] text-white shadow-sm'
                  : 'text-[#6A716E] hover:bg-[#EEF2F0] hover:text-[#181B1A]'
              }`}
            >
              <svg
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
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
            className="hidden h-10 w-10 items-center justify-center rounded-full text-[#6A716E] transition hover:bg-[#EEF2F0] hover:text-[#181B1A] lg:flex"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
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

        {/* Main Workspace */}
        <div className="flex-1 p-5 sm:p-8">
          <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl font-bold tracking-tight text-[#181B1A] sm:text-[28px]">
                  MarginGuard
                </h1>
                <span className="rounded-full bg-[#DCE8E4] px-3 py-1 text-xs font-semibold text-[#23433A]">
                  Resilience Simulator
                </span>
              </div>
              <p className="mt-1 text-sm text-[#6A716E]">
                Simulasi ketahanan margin, umur stok, dan alokasi belanja ulang saat gejolak harga.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative w-full sm:w-64">
                <svg
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C9390]"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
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
                  className="w-full rounded-full border border-black/[0.06] bg-white py-2.5 pl-10 pr-4 text-sm text-[#181B1A] placeholder-[#8C9390] shadow-xs focus:border-[#181B1A] focus:outline-none"
                />
              </div>
            </div>
          </header>

          {errorMsg && (
            <div className="mt-5 rounded-2xl bg-[#FCE4EC] px-4 py-3 text-sm font-medium text-[#881337]">
              {errorMsg}
            </div>
          )}

          {/* Asymmetric Bento Grid */}
          <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* LEFT COLUMN */}
            <div className="space-y-6 xl:col-span-8">
              {/* Row 1: 2 Hero Pastel Cards */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="relative flex flex-col justify-between rounded-[28px] bg-[#D7E6E1] p-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="inline-block rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-[#23433A]">
                        Rata-rata Margin
                      </span>
                      <div className="mt-4 flex items-baseline gap-2.5">
                        <span className="text-4xl font-extrabold tracking-tight text-[#181B1A]">
                          {result ? `${result.summary.avgSimulatedMarginPct}%` : '—'}
                        </span>
                        {result && (
                          <span className="text-xs font-medium text-[#475D56]">
                            dari awal {result.summary.avgBaselineMarginPct}%
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={handleApplyAllRecommendedPrices}
                      title="Sesuaikan semua harga jual ke target aman"
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#181B1A] shadow-xs transition hover:scale-105"
                    >
                      ↗
                    </button>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-black/[0.07] pt-3.5 text-xs">
                    <span className="font-medium text-[#374B45]">
                      Target aman: <strong>{targetMarginPct}%</strong>
                    </span>
                    <button
                      onClick={handleApplyAllRecommendedPrices}
                      className="font-bold text-[#181B1A] underline decoration-black/30 underline-offset-2 hover:decoration-black"
                    >
                      Amankan Semua Harga
                    </button>
                  </div>
                </div>

                <div className="relative flex flex-col justify-between rounded-[28px] bg-[#FBE5A2] p-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <span className="inline-block rounded-full bg-white/85 px-3 py-1 text-xs font-semibold text-[#5C4810]">
                        Estimasi Laba / Hari
                      </span>
                      <div className="mt-4">
                        <span className="text-3xl font-extrabold tracking-tight text-[#181B1A] sm:text-4xl">
                          {result ? formatRupiah(result.summary.projectedDailyProfit) : '—'}
                        </span>
                      </div>
                    </div>
                    <span className="rounded-full bg-white/85 px-2.5 py-1 text-xs font-bold text-[#5C4810]">
                      {items.length} SKU
                    </span>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-black/[0.07] pt-3.5 text-xs text-[#544314]">
                    <span>
                      Terpakai Restock:{' '}
                      <strong>
                        {result ? formatRupiah(result.summary.budgetAllocated) : 'Rp0'}
                      </strong>
                    </span>
                    <span>
                      Sisa:{' '}
                      <strong>
                        {result ? formatRupiah(result.summary.budgetRemaining) : 'Rp0'}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>

              {/* Row 2: 3 Mini Status Pills */}
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#181B1A]">
                    Status Ketahanan Stok ({items.length})
                  </h2>
                  {loading && (
                    <span className="text-xs font-medium text-[#6A716E]">Memperbarui...</span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                  <div className="flex items-center justify-between rounded-[24px] bg-[#FCE2EC] p-4">
                    <div>
                      <p className="text-xs font-semibold text-[#7A2847]">Margin Kritis</p>
                      <p className="mt-1 text-2xl font-extrabold text-[#181B1A]">
                        {result?.summary.criticalItemsCount ?? 0}
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveTab('restock')}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-sm font-bold text-[#181B1A] transition hover:scale-105"
                    >
                      ↗
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-[24px] bg-[#E5DDF7] p-4">
                    <div>
                      <p className="text-xs font-semibold text-[#42326E]">Stok &lt; 3.5 Hari</p>
                      <p className="mt-1 text-2xl font-extrabold text-[#181B1A]">
                        {result?.summary.lowRunwayItemsCount ?? 0}
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveTab('restock')}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-sm font-bold text-[#181B1A] transition hover:scale-105"
                    >
                      ↗
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-[24px] bg-[#E3ECE9] p-4">
                    <div>
                      <p className="text-xs font-semibold text-[#2A4940]">Kondisi Aman</p>
                      <p className="mt-1 text-2xl font-extrabold text-[#181B1A]">
                        {healthyCount}
                      </p>
                    </div>
                    <button
                      onClick={() => setActiveTab('overview')}
                      className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-sm font-bold text-[#181B1A] transition hover:scale-105"
                    >
                      ↗
                    </button>
                  </div>
                </div>
              </div>

              {/* Row 3: Decision Brief Card (Gemini Structured Output) */}
              <div className="rounded-[28px] border border-black/[0.06] bg-white p-5 sm:p-6">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-[#181B1A]">
                        Ringkasan Keputusan Taktis
                      </h2>
                      <span className="rounded-full bg-[#E5DDF7] px-2.5 py-0.5 text-[11px] font-bold text-[#42326E]">
                        {brief?.source === 'gemini' ? 'Gemini Brief' : 'Decision Engine'}
                      </span>
                    </div>
                    <p className="text-xs text-[#6A716E]">
                      Menerjemahkan angka simulasi menjadi prioritas aksi operasional toko.
                    </p>
                  </div>

                  <button
                    onClick={handleGenerateBrief}
                    disabled={analyzingBrief || !result}
                    className="self-start rounded-full bg-[#181B1A] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#313634] disabled:opacity-50 sm:self-auto"
                  >
                    {analyzingBrief ? 'Menganalisis...' : brief ? 'Perbarui Analisis' : 'Buat Ringkasan Aksi'}
                  </button>
                </div>

                {brief && (
                  <div className="mt-4 rounded-2xl bg-[#F7F8F7] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-[#181B1A]">{brief.headline}</p>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          brief.urgencyLevel === 'KRITIS'
                            ? 'bg-[#FCE2EC] text-[#881337]'
                            : brief.urgencyLevel === 'WASPADA'
                            ? 'bg-[#FBE5A2] text-[#634B0B]'
                            : 'bg-[#DCE8E4] text-[#23433A]'
                        }`}
                      >
                        {brief.urgencyLevel}
                      </span>
                    </div>

                    <ul className="space-y-1.5 text-xs text-[#3A403E]">
                      {brief.topActions.map((action, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-0.5 font-bold text-[#181B1A]">{idx + 1}.</span>
                          <span>{action}</span>
                        </li>
                      ))}
                    </ul>

                    {brief.budgetNote && (
                      <p className="border-t border-black/[0.06] pt-2.5 text-xs font-medium text-[#6A716E]">
                        {brief.budgetNote}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Row 4: Tabel Evaluasi & Rekomendasi */}
              <div className="overflow-hidden rounded-[28px] border border-black/[0.05] bg-white p-5 sm:p-6">
                <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <h2 className="text-base font-bold text-[#181B1A]">
                      {activeTab === 'restock'
                        ? 'Daftar Item Prioritas & Mendesak'
                        : 'Analisis Ketahanan per Barang'}
                    </h2>
                    <p className="text-xs text-[#6A716E]">
                      Klik tombol harga saran untuk langsung memulihkan margin barang kritis.
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 rounded-full bg-[#F2F4F3] p-1 text-xs">
                    <button
                      onClick={() => setActiveTab('overview')}
                      className={`rounded-full px-3 py-1 font-semibold transition ${
                        activeTab === 'overview'
                          ? 'bg-[#181B1A] text-white'
                          : 'text-[#6A716E] hover:text-[#181B1A]'
                      }`}
                    >
                      Semua ({result?.evaluatedItems.length ?? 0})
                    </button>
                    <button
                      onClick={() => setActiveTab('restock')}
                      className={`rounded-full px-3 py-1 font-semibold transition ${
                        activeTab === 'restock'
                          ? 'bg-[#181B1A] text-white'
                          : 'text-[#6A716E] hover:text-[#181B1A]'
                      }`}
                    >
                      Perlu Aksi
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-black/[0.06] text-[11px] font-semibold uppercase tracking-wider text-[#8C9390]">
                        <th className="pb-3 pr-3">Barang</th>
                        <th className="px-3 pb-3">Modal Simulasi</th>
                        <th className="px-3 pb-3">Jual &amp; Margin</th>
                        <th className="px-3 pb-3">Runway</th>
                        <th className="px-3 pb-3">Status</th>
                        <th className="px-3 pb-3">Saran Restock</th>
                        <th className="pb-3 pl-3 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-black/[0.05]">
                      {filteredItems.map((item) => (
                        <tr key={item.id} className="group transition hover:bg-[#F7F9F8]">
                          <td className="py-3.5 pr-3">
                            <div className="font-bold text-[#181B1A]">{item.name}</div>
                            <div className="text-xs text-[#6A716E]">
                              {item.category} • {item.stock} unit ({item.simulatedDailySales}/hr)
                            </div>
                          </td>

                          <td className="px-3 py-3.5">
                            <div className="font-semibold text-[#181B1A]">
                              {formatRupiah(item.simulatedCost)}
                            </div>
                            <div className="text-[11px] text-[#8C9390]">
                              Histori{' '}
                              <span
                                className={
                                  item.historicalChangePct > 0
                                    ? 'font-semibold text-rose-600'
                                    : item.historicalChangePct < 0
                                    ? 'font-semibold text-emerald-700'
                                    : ''
                                }
                              >
                                {item.historicalChangePct > 0
                                  ? `+${item.historicalChangePct}%`
                                  : `${item.historicalChangePct}%`}
                              </span>
                            </div>
                          </td>

                          <td className="px-3 py-3.5">
                            <div className="font-semibold text-[#181B1A]">
                              {formatRupiah(item.sellingPrice)}
                            </div>
                            <div
                              className={`text-xs font-bold ${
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

                          <td className="px-3 py-3.5">
                            <span
                              className={`font-bold ${
                                item.runwayDays <= 3.5 ? 'text-amber-700' : 'text-[#181B1A]'
                              }`}
                            >
                              {item.runwayDays} hr
                            </span>
                          </td>

                          <td className="px-3 py-3.5">
                            {item.riskStatus === 'CRITICAL_MARGIN' && (
                              <span className="inline-block whitespace-nowrap rounded-full bg-[#FCE2EC] px-2.5 py-1 text-[11px] font-bold text-[#881337]">
                                Margin Kritis
                              </span>
                            )}
                            {item.riskStatus === 'LOW_RUNWAY' && (
                              <span className="inline-block whitespace-nowrap rounded-full bg-[#FBE5A2] px-2.5 py-1 text-[11px] font-bold text-[#634B0B]">
                                Segera Restock
                              </span>
                            )}
                            {item.riskStatus === 'HEALTHY' && (
                              <span className="inline-block whitespace-nowrap rounded-full bg-[#DCE8E4] px-2.5 py-1 text-[11px] font-bold text-[#23433A]">
                                Aman
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-3.5">
                            {item.recommendedRestockQty > 0 ? (
                              <div>
                                <span className="font-bold text-[#181B1A]">
                                  +{item.recommendedRestockQty} unit
                                </span>
                                <div className="text-[11px] text-[#6A716E]">
                                  {formatRupiah(item.estimatedRestockCost)}
                                </div>
                              </div>
                            ) : (
                              <span className="whitespace-nowrap text-xs text-[#8C9390]">
                                {item.simulatedMarginPct <= 2 ? 'Naikkan harga dulu' : '—'}
                              </span>
                            )}
                          </td>

                          <td className="py-3.5 pl-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {item.sellingPrice < item.recommendedPrice && (
                                <button
                                  onClick={() =>
                                    handleApplyRecommendedPrice(item.id, item.recommendedPrice)
                                  }
                                  className="whitespace-nowrap rounded-full bg-[#181B1A] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#323836]"
                                >
                                  Set {formatRupiah(item.recommendedPrice)}
                                </button>
                              )}
                              <button
                                onClick={() => handleDeleteItem(item.id)}
                                className="rounded-full p-1.5 text-xs text-[#8C9390] transition hover:bg-rose-50 hover:text-rose-600"
                                title="Hapus item"
                              >
                                ✕
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN */}
            <div className="space-y-6 xl:col-span-4">
              <div className="rounded-[28px] border border-black/[0.05] bg-white p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-[#181B1A]">Skenario Guncangan</h2>
                  <span className="text-xs font-medium text-[#6A716E]">1-Klik Preset</span>
                </div>

                <div className="mt-4 space-y-2.5">
                  {presets.map((preset) => {
                    const isActive = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        onClick={() => applyPreset(preset)}
                        className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left transition ${
                          isActive
                            ? 'bg-[#181B1A] text-white'
                            : 'bg-[#F4F6F5] text-[#181B1A] hover:bg-[#E7ECEA]'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-bold">{preset.label}</div>
                          <div
                            className={`mt-0.5 text-xs ${
                              isActive ? 'text-white/75' : 'text-[#6A716E]'
                            }`}
                          >
                            {preset.description}
                          </div>
                        </div>
                        <span
                          className={`ml-3 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            isActive ? 'bg-white text-[#181B1A]' : 'bg-white text-[#6A716E]'
                          }`}
                        >
                          {isActive ? '✓' : '→'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {activePresetId === 'custom' && (
                  <p className="mt-3 text-xs font-medium text-[#6A716E]">
                    Mode kustom aktif berdasarkan pengaturan slider di bawah.
                  </p>
                )}
              </div>

              <div className="space-y-5 rounded-[28px] border border-black/[0.05] bg-white p-6">
                <h2 className="text-base font-bold text-[#181B1A]">Tuas Simulasi Manual</h2>

                <div>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[#4F5653]">Perubahan Harga Modal</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-bold ${
                        costShockPct > 0
                          ? 'bg-[#FCE2EC] text-[#881337]'
                          : costShockPct < 0
                          ? 'bg-[#DCE8E4] text-[#23433A]'
                          : 'bg-[#F2F4F3] text-[#181B1A]'
                      }`}
                    >
                      {costShockPct > 0 ? `+${costShockPct}%` : `${costShockPct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={60}
                    step={5}
                    value={costShockPct}
                    onChange={(e) => {
                      setActivePresetId('custom');
                      setCostShockPct(Number(e.target.value));
                    }}
                    className="mt-2.5 w-full accent-[#181B1A]"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-[#8C9390]">
                    <span>-30%</span>
                    <span>0%</span>
                    <span>+60%</span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[#4F5653]">Pergeseran Permintaan</span>
                    <span className="rounded-full bg-[#F2F4F3] px-2.5 py-0.5 font-bold text-[#181B1A]">
                      {demandShiftPct > 0 ? `+${demandShiftPct}%` : `${demandShiftPct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-50}
                    max={50}
                    step={5}
                    value={demandShiftPct}
                    onChange={(e) => {
                      setActivePresetId('custom');
                      setDemandShiftPct(Number(e.target.value));
                    }}
                    className="mt-2.5 w-full accent-[#181B1A]"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-[#8C9390]">
                    <span>Sepi -50%</span>
                    <span>0%</span>
                    <span>Ramai +50%</span>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[#4F5653]">Target Margin Aman</span>
                    <span className="rounded-full bg-[#DCE8E4] px-2.5 py-0.5 font-bold text-[#23433A]">
                      {targetMarginPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={35}
                    step={1}
                    value={targetMarginPct}
                    onChange={(e) => {
                      setActivePresetId('custom');
                      setTargetMarginPct(Number(e.target.value));
                    }}
                    className="mt-2.5 w-full accent-[#181B1A]"
                  />
                </div>

                <div className="border-t border-black/[0.06] pt-4">
                  <label className="block text-xs font-semibold text-[#4F5653]">
                    Modal Belanja Restock (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={restockBudget}
                    onChange={(e) => {
                      setActivePresetId('custom');
                      setRestockBudget(Math.max(0, Number(e.target.value)));
                    }}
                    className="mt-2 w-full rounded-2xl border border-black/[0.08] bg-[#F7F8F7] px-3.5 py-2.5 text-sm font-bold text-[#181B1A] focus:border-[#181B1A] focus:bg-white focus:outline-none"
                  />
                  {activePreset && (
                    <p className="mt-1.5 text-[11px] text-[#8C9390]">
                      Aktif: {activePreset.label}
                    </p>
                  )}
                </div>
              </div>

              <div className="rounded-[28px] bg-[#E3ECE9] p-6">
                <h2 className="text-base font-bold text-[#181B1A]">Tambah Item Toko</h2>
                <p className="mt-0.5 text-xs text-[#475D56]">
                  Masukkan barang dagangan atau bahan baku baru ke simulasi.
                </p>

                <form onSubmit={handleAddItem} className="mt-4 space-y-3">
                  <input
                    type="text"
                    placeholder="Nama barang (mis. Mie Instan Dus)"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="w-full rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 text-sm text-[#181B1A] placeholder-[#8C9390] focus:outline-none"
                  />

                  <div className="grid grid-cols-2 gap-2.5">
                    <select
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="rounded-2xl border border-black/[0.06] bg-white px-3 py-2.5 text-sm text-[#181B1A] focus:outline-none"
                    >
                      <option value="Sembako">Sembako</option>
                      <option value="Protein">Protein</option>
                      <option value="Minuman">Minuman</option>
                      <option value="Bahan Kue">Bahan Kue</option>
                      <option value="Lainnya">Lainnya</option>
                    </select>

                    <input
                      type="number"
                      placeholder="Stok (unit)"
                      value={newStock}
                      onChange={(e) => setNewStock(e.target.value)}
                      className="rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 text-sm text-[#181B1A] placeholder-[#8C9390] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="number"
                      placeholder="Modal (Rp)"
                      value={newCost}
                      onChange={(e) => setNewCost(e.target.value)}
                      className="rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 text-sm text-[#181B1A] placeholder-[#8C9390] focus:outline-none"
                    />
                    <input
                      type="number"
                      placeholder="Harga Jual (Rp)"
                      value={newPrice}
                      onChange={(e) => setNewPrice(e.target.value)}
                      className="rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 text-sm text-[#181B1A] placeholder-[#8C9390] focus:outline-none"
                    />
                  </div>

                  <input
                    type="number"
                    placeholder="Rata-rata terjual / hari (unit)"
                    value={newSales}
                    onChange={(e) => setNewSales(e.target.value)}
                    className="w-full rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 text-sm text-[#181B1A] placeholder-[#8C9390] focus:outline-none"
                  />

                  <button
                    type="submit"
                    className="w-full rounded-full bg-[#181B1A] py-3 text-sm font-bold text-white transition hover:bg-[#2F3533]"
                  >
                    + Masukkan ke Simulasi
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
