import { NextResponse } from 'next/server';
import { denyUnlessAdmin } from '@/lib/guard';
import { supabaseAdmin } from '@/lib/supabase';
import { fail, serverError } from '@/lib/http';
import { paymentOf, pointCalc } from '@/lib/domestic';
import { buildChecks, fromAi, fromReceipt, fromVoucher, pickVoucher } from '@/lib/verify';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f-]{36}$/i;
const STATUS = { ok: 'match', warn: 'warn', mismatch: 'mismatch' } as const;

/**
 * GET /api/verify/:id → VerifyResult
 * 사원 입력 · AI 판독(ai_raw) · ERP 전표(erp_vouchers)를 비교하고 validation_results에 저장한다.
 * receipts.verify_status도 match/warn/mismatch로 바꾼다. 관리자가 이미 '검증 확인'한 건은 그대로 둔다.
 */
async function verify(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = denyUnlessAdmin(req);
    if (denied) return denied;
    const { id } = await params;
    if (!UUID.test(id)) return fail('잘못된 영수증 번호예요.');
    const db = supabaseAdmin();
    const { data: r, error } = await db.from('receipts').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!r) return fail('영수증을 찾을 수 없어요.', 404);

    const me = fromReceipt(r);
    // 후보 전표: 같은 총액 또는 같은 사업자번호 (전표가 아직 적재 안 됐으면 빈 목록)
    // 포인트를 쓴 건은 ERP에 포인트를 뺀 금액이 적히므로 그 금액도 후보로 찾는다
    const paid = pointCalc({ ...paymentOf(me), total: me.total ?? undefined })?.paid;
    const ors = [me.total !== null && `total.eq.${me.total}`, paid != null && paid !== me.total && `total.eq.${paid}`, me.bizNo && `biz_no.eq.${me.bizNo}`].filter(Boolean).join(',');
    let vouchers: ReturnType<typeof fromVoucher>[] = [];
    if (ors) {
      const { data, error: vErr } = await db.from('erp_vouchers').select('*').or(ors).limit(200);
      if (vErr) throw vErr;
      vouchers = (data ?? []).map(fromVoucher);
    }
    const v = pickVoucher(me, vouchers);
    const result = buildChecks(id, me, fromAi(r.ai_raw), v);

    if (r.image_path?.startsWith('manual/')) {
      result.checks.push({ field:'total', label:'영수증 증빙', status:'warn', message:'사진 없이 직접 등록한 거래입니다. 증빙을 확인해 주세요.' });
      if (result.overall === 'ok') result.overall = 'warn';
    }
    await db.from('validation_results').delete().eq('receipt_id', id);
    const { error: iErr } = await db.from('validation_results').insert(
      result.checks.map((c) => ({
        receipt_id: id, voucher_id: v?.id ?? null, field: c.field, label: c.label,
        receipt_value: c.receipt?.toString() ?? null, ai_value: c.ai?.toString() ?? null, voucher_value: c.voucher?.toString() ?? null,
        status: c.status, message: c.message ?? null,
      })),
    );
    if (iErr) throw iErr;

    const next = STATUS[result.overall];
    if (r.verify_status !== 'confirmed' && r.verify_status !== next) {
      const { error: uErr } = await db.from('receipts').update({ verify_status: next }).eq('id', id);
      if (uErr) throw uErr;
      await db.from('audit_logs').insert({ receipt_id: id, actor: 'system', action: 'verify', before: { verify_status: r.verify_status }, after: { verify_status: next } });
    }
    return NextResponse.json({ ...result, voucherNo: v?.voucherNo ?? null });
  } catch (e) {
    return serverError(e);
  }
}

export const GET = verify;
export const POST = verify;
