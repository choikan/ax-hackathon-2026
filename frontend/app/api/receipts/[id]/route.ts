import { access, canReadReceipt } from '@/lib/access';
import { paymentError } from '@/lib/domestic';
import { NextResponse } from 'next/server';
import { BUCKET, supabaseAdmin } from '@/lib/supabase';
import { fail, serverError } from '@/lib/http';
import { companionRows, RECEIPT_SELECT, toApiRow, toDbRow } from '@/lib/receipts';
import type { ReceiptCreate } from '@/lib/types';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

async function load(id: string) {
  return supabaseAdmin().from('receipts').select(RECEIPT_SELECT).eq('id', id).maybeSingle();
}

/** GET /api/receipts/:id */
export async function GET(req: Request, { params }: Ctx) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    const { id } = await params;
    if (!UUID.test(id)) return fail('잘못된 영수증 번호예요.', 404);
    const { data, error } = await load(id);
    if (error) throw error;
    if (!data || !canReadReceipt(a, data.employee_id)) return fail('영수증을 찾을 수 없어요.', 404);
    return NextResponse.json(await toApiRow(data));
  } catch (e) {
    return serverError(e);
  }
}

/** PATCH /api/receipts/:id  body: 바꿀 항목만 (companions를 보내면 통째로 교체) */
export async function PATCH(req: Request, { params }: Ctx) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    const { id } = await params;
    if (!UUID.test(id)) return fail('잘못된 영수증 번호예요.', 404);
    const body = (await req.json().catch(() => null)) as (Partial<ReceiptCreate> & { actor?: string }) | null;
    if (!body) return fail('요청 형식이 올바르지 않아요.');
    const problem = paymentError(body);
    if (problem) return fail(problem);
    const db = supabaseAdmin();
    const { data: before } = await load(id);
    if (!before || !canReadReceipt(a, before.employee_id)) return fail('영수증을 찾을 수 없어요.', 404);
    if (before.verify_status === 'confirmed') return fail('검증 완료 내역은 수정·삭제할 수 없어요.', 409);

    const patch = toDbRow({ ...body, employeeId: undefined, imagePath: undefined, imageHash: undefined }, before);
    if (Object.keys(patch).length || body.companions) {
      // 값이 바뀌면 다시 검증해야 하므로 확인 상태를 되돌린다
      const { data: updated, error } = await db.from('receipts').update({ verify_status: 'unverified', ...patch }).eq('id', id).neq('verify_status', 'confirmed').select('id').maybeSingle();
      if (error) {
        if (error.code === '23503') return fail('계정과목 또는 세부계정 값이 목록에 없어요.');
        throw error;
      }
      if (!updated) return fail('검증 완료 내역은 수정할 수 없어요.', 409);
    }
    if (body.companions) {
      await db.from('receipt_companions').delete().eq('receipt_id', id);
      const comps = companionRows(id, body.companions);
      if (comps.length) {
        const { error } = await db.from('receipt_companions').insert(comps);
        if (error) throw error;
      }
    }
    const { data: after } = await load(id);
    await db.from('audit_logs').insert({ receipt_id: id, actor: a.mode === 'demo' ? before.employee_id : a.actor, action: 'update', before, after });
    return NextResponse.json(await toApiRow(after));
  } catch (e) {
    return serverError(e);
  }
}

/** DELETE /api/receipts/:id  (사진도 함께 삭제) */
export async function DELETE(req: Request, { params }: Ctx) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    const { id } = await params;
    if (!UUID.test(id)) return fail('잘못된 영수증 번호예요.', 404);
    const db = supabaseAdmin();
    const { data: before } = await load(id);
    if (!before || !canReadReceipt(a, before.employee_id)) return fail('영수증을 찾을 수 없어요.', 404);
    if (before.verify_status === 'confirmed') return fail('검증 완료 내역은 수정·삭제할 수 없어요.', 409);
    const { data: removed, error } = await db.from('receipts').delete().eq('id', id).neq('verify_status', 'confirmed').select('id').maybeSingle();
    if (error) throw error;
    if (!removed) return fail('검증 완료 내역은 삭제할 수 없어요.', 409);
    if (a.mode === 'private' && !before.image_path.startsWith('manual/')) await db.storage.from(BUCKET).remove([before.image_path]);
    await db.from('audit_logs').insert({ receipt_id: null, actor: a.mode === 'demo' ? before.employee_id : a.actor, action: 'delete', before });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return serverError(e);
  }
}
