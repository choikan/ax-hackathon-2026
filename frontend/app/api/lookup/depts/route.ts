import { access, demoDepts } from '@/lib/access';
import { NextResponse } from 'next/server';
import { erpDepts, erpEnabled } from '@/lib/erp';

export const runtime = 'nodejs';

/** GET /api/lookup/depts → { depts: { 부서번호: 부서명 }, mock } (월말 부서별 합계용) */
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  if (erpEnabled()) {
    try {
      return NextResponse.json({ depts: await erpDepts(), mock: false });
    } catch (e) {
      console.error('erp depts failed', e);
    }
  }
  return NextResponse.json({ depts: a.mode === 'demo' ? demoDepts : {}, mock: true });
}
