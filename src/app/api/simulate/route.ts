import { NextRequest, NextResponse } from 'next/server';
import { runSimulation } from '@/lib/simulationEngine';
import { SimulationInput } from '@/types/simulation';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Partial<SimulationInput>;

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json(
        { error: 'Daftar barang tidak boleh kosong.' },
        { status: 400 }
      );
    }

    for (const item of body.items) {
      if (
        !item.name ||
        typeof item.currentCost !== 'number' ||
        item.currentCost <= 0 ||
        typeof item.sellingPrice !== 'number' ||
        item.sellingPrice <= 0 ||
        typeof item.stock !== 'number' ||
        item.stock < 0 ||
        typeof item.dailySales !== 'number' ||
        item.dailySales < 0
      ) {
        return NextResponse.json(
          { error: `Data barang "${item.name || 'tanpa nama'}" tidak valid.` },
          { status: 400 }
        );
      }
    }

    const input: SimulationInput = {
      items: body.items,
      costShockPct: Number(body.costShockPct ?? 0),
      demandShiftPct: Number(body.demandShiftPct ?? 0),
      targetMarginPct: Number(body.targetMarginPct ?? 15),
      restockBudget: Math.max(0, Number(body.restockBudget ?? 0)),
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
