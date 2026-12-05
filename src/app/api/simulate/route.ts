import { NextRequest, NextResponse } from 'next/server';
import { runSimulation } from '@/lib/simulationEngine';
import { SimulationInput, StoreItem } from '@/types/simulation';

const MAX_BODY_CHARS = 200_000;
const MAX_ITEMS = 100;
const MAX_TEXT_LEN = 60;
const MAX_VALUE = 1_000_000_000;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteInRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

function readClampedNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function cleanText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LEN);
  return cleaned || fallback;
}

export async function POST(request: NextRequest) {
  try {
    const rawText = await request.text();
    if (rawText.length > MAX_BODY_CHARS) {
      return NextResponse.json(
        { error: 'Ukuran payload simulasi terlalu besar.' },
        { status: 413 }
      );
    }

    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json(
        { error: 'Format JSON request tidak valid.' },
        { status: 400 }
      );
    }

    if (!isRecord(body)) {
      return NextResponse.json(
        { error: 'Format request simulasi tidak valid.' },
        { status: 400 }
      );
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json(
        { error: 'Daftar barang tidak boleh kosong.' },
        { status: 400 }
      );
    }

    if (body.items.length > MAX_ITEMS) {
      return NextResponse.json(
        { error: `Maksimal ${MAX_ITEMS} barang per simulasi.` },
        { status: 400 }
      );
    }

    const sanitizedItems: StoreItem[] = [];
    for (let idx = 0; idx < body.items.length; idx++) {
      const entry = body.items[idx];
      if (!isRecord(entry)) {
        return NextResponse.json(
          { error: `Format data barang ke-${idx + 1} tidak valid.` },
          { status: 400 }
        );
      }

      const name = cleanText(entry.name, '');
      const { currentCost, sellingPrice, stock, dailySales, previousCost } = entry;

      if (
        !name ||
        !isFiniteInRange(currentCost, 1, MAX_VALUE) ||
        !isFiniteInRange(sellingPrice, 1, MAX_VALUE) ||
        !isFiniteInRange(stock, 0, MAX_VALUE) ||
        !isFiniteInRange(dailySales, 0, MAX_VALUE)
      ) {
        return NextResponse.json(
          { error: `Data barang "${name || 'tanpa nama'}" tidak valid.` },
          { status: 400 }
        );
      }

      sanitizedItems.push({
        id: cleanText(entry.id, `item-${idx + 1}`),
        name,
        category: cleanText(entry.category, 'Lainnya'),
        previousCost: isFiniteInRange(previousCost, 1, MAX_VALUE)
          ? previousCost
          : currentCost,
        currentCost,
        sellingPrice,
        stock,
        dailySales,
      });
    }

    const input: SimulationInput = {
      items: sanitizedItems,
      costShockPct: readClampedNumber(body.costShockPct, 0, -99, 100),
      demandShiftPct: readClampedNumber(body.demandShiftPct, 0, -95, 100),
      targetMarginPct: readClampedNumber(body.targetMarginPct, 15, 0, 100),
      restockBudget: readClampedNumber(body.restockBudget, 0, 0, MAX_VALUE),
    };

    const result = runSimulation(input);
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: 'Gagal memproses simulasi. Periksa format request.' },
      { status: 400 }
    );
  }
}