import 'server-only';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { fail, serverError } from '@/lib/http';

const UUID = /^[0-9a-f-]{36}$/i;

/** 관리자 검증 확인: verify_status → confirmed, 건마다 audit_logs에 누가 언제 눌렀는지 남긴다 */
export async function confirmIds(ids: unknown, actor = 'admin') {
  try {
    if (!Array.isArray(ids) || !ids.length) return fail('확인할 영수증을 골라 주세요.');
    const list = ids.filter((x): x is string => typeof x === 'string' && UUID.test(x));
    if (list.length !== ids.length) return fail('잘못된 영수증 번호가 있어요.');
    if (list.length > 500) return fail('한 번에 500건까지 확인할 수 있어요.');
    const db = supabaseAdmin();
    const { data: before, error: bErr } = await db.from('receipts').select('id, verify_status').in('id', list);
    if (bErr) throw bErr;
    if (!before?.length) return fail('영수증을 찾을 수 없어요.', 404);
    const { error } = await db.from('receipts').update({ verify_status: 'confirmed' }).in('id', list);
    if (error) throw error;
    const logs = before.map((b) => ({
      receipt_id: b.id, actor: (String(actor).startsWith('admin') ? String(actor) : 'admin').slice(0, 50), action: 'confirm',
      before: { verify_status: b.verify_status }, after: { verify_status: 'confirmed' },
    }));
    const { error: lErr } = await db.from('audit_logs').insert(logs);
    if (lErr) throw lErr;
    return NextResponse.json({ ok: true, confirmed: before.map((b) => b.id) });
  } catch (e) {
    return serverError(e);
  }
}
