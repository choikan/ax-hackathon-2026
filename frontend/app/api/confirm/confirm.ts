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
    if (!before?.length || before.length !== new Set(list).size) return fail('영수증을 찾을 수 없어요.', 404);
    if (before.some(b => b.verify_status === 'unverified')) return fail('먼저 검증 결과를 확인해 주세요.', 409);
    const { data: changed, error } = await db.from('receipts').update({ verify_status: 'confirmed' }).in('id', list).in('verify_status', ['match','warn','mismatch']).select('id');
    if (error) throw error;
    const changedIds = new Set((changed ?? []).map(b => b.id));
    const logs = before.filter(b => changedIds.has(b.id)).map((b) => ({
      receipt_id: b.id, actor: String(actor).slice(0, 50), action: 'confirm',
      before: { verify_status: b.verify_status }, after: { verify_status: 'confirmed' },
    }));
    if (logs.length) {
      const { error: lErr } = await db.from('audit_logs').insert(logs);
      if (lErr) throw lErr;
    }
    return NextResponse.json({ ok: true, confirmed: before.filter(b => changedIds.has(b.id) || b.verify_status === 'confirmed').map(b => b.id) });
  } catch (e) {
    return serverError(e);
  }
}
