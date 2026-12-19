import { NextResponse } from 'next/server';
import { aiInfo, aiStats } from '@/lib/ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/ai/stats → 이 서버가 최근 AI를 부른 시간·토큰·캐시 적중 수 (발표·튜닝용).
 * 사진과 판독 내용은 남기지 않는다. 서버를 다시 켜면 비워진다.
 */
export function GET() {
  return NextResponse.json({ ai: aiInfo(), ...aiStats() }, { headers: { 'Cache-Control': 'no-store' } });
}
