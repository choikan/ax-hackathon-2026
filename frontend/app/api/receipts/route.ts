import { access, employeeScope } from '@/lib/access';
import { validProof } from '@/lib/proof';
import { randomUUID } from 'node:crypto';
import { paymentError } from '@/lib/domestic';
import { NextResponse } from 'next/server';
import { BUCKET, supabaseAdmin } from '@/lib/supabase';
import { fail, serverError } from '@/lib/http';
import { companionRows, RECEIPT_SELECT, toApiRow, toDbRow } from '@/lib/receipts';
import type { ReceiptCreate } from '@/lib/types';

export const runtime = 'nodejs';

/**
 * GET /api/receipts?employeeId=demo-employee&month=2026-11&status=mismatch
 * 파라미터 없이 부르면 전체(관리자용). 최신순.
 */
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    const sp = new URL(req.url).searchParams;
    let q = supabaseAdmin().from('receipts').select(RECEIPT_SELECT).order('created_at', { ascending: false }).limit(500);
    const emp = employeeScope(a) ?? sp.get('employeeId');
    if (emp) q = q.eq('employee_id', emp);
    const status = sp.get('status');
    if (status) q = q.eq('verify_status', status);
    const month = sp.get('month');
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
      q = q.gte('paid_at', `${month}-01`).lt('paid_at', next);
    }
    const { data, error } = await q;
    if (error) throw error;
    return NextResponse.json(await Promise.all((data ?? []).map(toApiRow)));
  } catch (e) {
    return serverError(e);
  }
}

/** POST /api/receipts  body: ReceiptCreate → 생성된 ReceiptRow */
export async function POST(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    const body = (await req.json().catch(() => null)) as ReceiptCreate | null;
    if (!body) return fail('요청 형식이 올바르지 않아요.');
    if (employeeScope(a) && body.employeeId !== employeeScope(a)) return fail('본인 명의로만 등록할 수 있어요.', 403);
    const problem = paymentError(body);
    if (problem) return fail(problem);
    const manual = body.entryMode === 'manual' && !body.imagePath && !body.imageHash;
    if (manual) {
      const id = randomUUID();
      body.imagePath = 'manual/' + id;
      body.imageHash = 'manual-' + id;
    }
    if (!body.imagePath || !body.imageHash) return fail('영수증 사진을 먼저 올려 주세요.');
    if (body.total === undefined || body.total === null || String(body.total) === '')
      return fail('총 결제금액을 입력해 주세요.');

    const db = supabaseAdmin();
    if (!manual) {
      if (!validProof(a, body.imagePath, body.imageHash)) return fail('본인 업로드 사진을 먼저 등록해 주세요.', 403);
      if (a.mode === 'private') {
        const parts = body.imagePath.split('/');
        const name = parts.pop()!;
        const { data: objects, error: storageError } = await db.storage.from(BUCKET).list(parts.join('/'), { search: name });
        if (storageError || !objects?.some(o => o.name === name)) return fail('사진을 찾을 수 없어요.');
      }
    }
    const row = { employee_id: 'demo-employee', ...toDbRow(body), ...(employeeScope(a) ? { employee_id: employeeScope(a) } : {}), ...(manual ? {verify_status:'warn'} : {}) };
    const { data, error } = await db.from('receipts').insert(row).select('id').single();
    if (error) {
      if (error.code === '23505') return fail('이미 등록된 영수증 사진이에요.', 409);
      if (error.code === '23503') return fail('계정과목 또는 세부계정 값이 목록에 없어요.');
      throw error;
    }
    const comps = companionRows(data.id, body.companions);
    if (comps.length) {
      const { error: cErr } = await db.from('receipt_companions').insert(comps);
      if (cErr) throw cErr;
    }
    await db.from('audit_logs').insert({ receipt_id: data.id, actor: a.mode === 'demo' ? row.employee_id : a.actor, action: 'create', after: row });

    const { data: full, error: fErr } = await db.from('receipts').select(RECEIPT_SELECT).eq('id', data.id).single();
    if (fErr) throw fErr;
    return NextResponse.json(await toApiRow(full), { status: 201 });
  } catch (e) {
    return serverError(e);
  }
}
