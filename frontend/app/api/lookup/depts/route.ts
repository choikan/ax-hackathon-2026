import { NextResponse } from 'next/server';
import { erpDepts, erpEnabled } from '@/lib/erp';

export const runtime = 'nodejs';

/** GET /api/lookup/depts → { depts: { 부서번호: 부서명 }, mock } (월말 부서별 합계용) */
export async function GET() {
  if (erpEnabled()) {
    try {
      return NextResponse.json({ depts: await erpDepts(), mock: false });
    } catch (e) {
      console.error('erp depts failed', e);
    }
  }
  return NextResponse.json({ depts: {}, mock: true });
}
