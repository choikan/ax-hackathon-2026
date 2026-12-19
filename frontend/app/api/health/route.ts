import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health → DB·버킷 연결 확인용 (값은 노출하지 않음) */
export async function GET() {
  try {
    const db = supabaseAdmin();
    const tables = ['accounts', 'erp_vouchers', 'receipts', 'receipt_companions', 'validation_results', 'audit_logs'];
    const counts: Record<string, number | string> = {};
    for (const t of tables) {
      const { count, error } = await db.from(t).select('*', { count: 'exact', head: true });
      counts[t] = error ? `오류: ${error.message}` : (count ?? 0);
    }
    const { error: bErr } = await db.storage.getBucket('receipts');
    return NextResponse.json({ ok: true, counts, bucket: bErr ? `오류: ${bErr.message}` : 'ok' });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : '연결 실패' }, { status: 500 });
  }
}
