import { NextRequest, NextResponse } from 'next/server';
import { SimulationResult } from '@/types/simulation';

interface DecisionBrief {
  headline: string;
  urgencyLevel: 'STABIL' | 'WASPADA' | 'KRITIS';
  topActions: string[];
  budgetNote: string;
  source: 'gemini' | 'fallback';
}

function buildFallbackBrief(
  result: SimulationResult,
  costShockPct: number,
  demandShiftPct: number
): DecisionBrief {
  const { summary, evaluatedItems } = result;
  const criticalNames = evaluatedItems
    .filter((i) => i.riskStatus === 'CRITICAL_MARGIN')
    .map((i) => i.name);
  const lowStockNames = evaluatedItems
    .filter((i) => i.riskStatus === 'LOW_RUNWAY')
    .map((i) => i.name);

  const urgencyLevel: DecisionBrief['urgencyLevel'] =
    summary.criticalItemsCount > 0
      ? 'KRITIS'
      : summary.lowRunwayItemsCount > 0
      ? 'WASPADA'
      : 'STABIL';

  const topActions: string[] = [];

  if (criticalNames.length > 0) {
    topActions.push(
      `Segera sesuaikan harga jual untuk ${criticalNames.slice(0, 3).join(', ')} sebelum melakukan restock agar tidak menjual di bawah margin aman.`
    );
  } else {
    topActions.push(
      `Margin seluruh SKU masih terjaga di rata-rata ${summary.avgSimulatedMarginPct}%; pertahankan harga jual saat ini untuk menjaga daya saing.`
    );
  }

  if (lowStockNames.length > 0) {
    topActions.push(
      `Prioritaskan pembelian ulang untuk ${lowStockNames.slice(0, 3).join(', ')} karena stok bertahan kurang dari 3,5 hari.`
    );
  } else {
    topActions.push(
      `Stok seluruh barang berada pada level aman di atas 3,5 hari penjualan harian.`
    );
  }

  topActions.push(
    costShockPct > 0 || demandShiftPct < 0
      ? `Pantau perputaran barang harian dan tahan pembelian barang margin tipis selama tekanan biaya (+${costShockPct}%) berlangsung.`
      : `Manfaatkan kondisi stabil untuk menjaga ketersediaan barang cepat laku ber-margin tinggi.`
  );

  return {
    headline:
      urgencyLevel === 'KRITIS'
        ? `${summary.criticalItemsCount} produk mengalami tekanan margin serius dan butuh penyesuaian harga segera.`
        : urgencyLevel === 'WASPADA'
        ? `Margin masih terkendali, namun ${summary.lowRunwayItemsCount} produk perlu segera di-restock.`
        : `Ketahanan toko berada dalam kondisi sehat dengan estimasi laba ${summary.projectedDailyProfit.toLocaleString('id-ID')}/hari.`,
    urgencyLevel,
    topActions,
    budgetNote: `Dana restock teralokasi Rp${summary.budgetAllocated.toLocaleString('id-ID')} dengan sisa cadangan kas Rp${summary.budgetRemaining.toLocaleString('id-ID')}.`,
    source: 'fallback',
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = body.result as SimulationResult | undefined;
    const costShockPct = Number(body.costShockPct ?? 0);
    const demandShiftPct = Number(body.demandShiftPct ?? 0);
    const targetMarginPct = Number(body.targetMarginPct ?? 15);

    if (!result || !result.summary || !Array.isArray(result.evaluatedItems)) {
      return NextResponse.json(
        { error: 'Data hasil simulasi tidak lengkap.' },
        { status: 400 }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(buildFallbackBrief(result, costShockPct, demandShiftPct));
    }

    const compactItems = result.evaluatedItems.map((i) => ({
      name: i.name,
      simulatedCost: i.simulatedCost,
      sellingPrice: i.sellingPrice,
      recommendedPrice: i.recommendedPrice,
      simulatedMarginPct: i.simulatedMarginPct,
      runwayDays: i.runwayDays,
      riskStatus: i.riskStatus,
      recommendedRestockQty: i.recommendedRestockQty,
      estimatedRestockCost: i.estimatedRestockCost,
    }));

    const prompt = `Kamu adalah analis operasional ritel mikro untuk aplikasi MarginGuard.
Berdasarkan data hasil simulasi deterministik berikut (JANGAN ubah atau mengarang angka baru):
- Perubahan harga modal: ${costShockPct}%
- Pergeseran permintaan: ${demandShiftPct}%
- Target margin aman: ${targetMarginPct}%
- Ringkasan: ${JSON.stringify(result.summary)}
- Detail barang: ${JSON.stringify(compactItems)}

Buat ringkasan keputusan taktis dalam Bahasa Indonesia yang ringkas, jelas, dan langsung bisa dieksekusi pemilik toko dalam format JSON persis seperti skema berikut:
{
  "headline": "1 kalimat ringkasan kondisi toko saat ini",
  "urgencyLevel": "STABIL" | "WASPADA" | "KRITIS",
  "topActions": ["tindakan konkret 1", "tindakan konkret 2", "tindakan konkret 3"],
  "budgetNote": "1 kalimat evaluasi alokasi modal restock"
}`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      return NextResponse.json(buildFallbackBrief(result, costShockPct, demandShiftPct));
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) {
      return NextResponse.json(buildFallbackBrief(result, costShockPct, demandShiftPct));
    }

    const parsed = JSON.parse(rawText) as Omit<DecisionBrief, 'source'>;

    return NextResponse.json({
      headline: parsed.headline,
      urgencyLevel: parsed.urgencyLevel || 'WASPADA',
      topActions: Array.isArray(parsed.topActions) ? parsed.topActions.slice(0, 3) : [],
      budgetNote: parsed.budgetNote || '',
      source: 'gemini',
    } satisfies DecisionBrief);
  } catch {
    return NextResponse.json(
      { error: 'Gagal menghasilkan ringkasan analisis.' },
      { status: 500 }
    );
  }
}
