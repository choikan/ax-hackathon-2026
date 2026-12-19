import { access } from '@/lib/access';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/health → DB·버킷 연결 확인용 (값은 노출하지 않음) */
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    const db = supabaseAdmin();
    const { error } = await db.from('accounts').select('code').limit(1);
    return NextResponse.json({ ok: !error }, {status: error ? 503 : 200});
  } catch {
    return NextResponse.json({ ok: false, error: '연결 실패' }, { status: 500 });
  }
}
