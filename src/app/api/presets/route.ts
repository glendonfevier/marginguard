import { NextResponse } from 'next/server';
import { INITIAL_ITEMS, SCENARIO_PRESETS } from '@/lib/seedData';

export async function GET() {
  return NextResponse.json({
    items: INITIAL_ITEMS,
    presets: SCENARIO_PRESETS,
  });
}
