import { NextResponse } from 'next/server';
import { denyUnlessAdmin } from '@/lib/guard';
import { aiInfo } from '@/lib/ai';
import { analyzeStored, PhotoError } from '@/lib/analyze';
import { fail, serverError } from '@/lib/http';
import { supabaseAdmin } from '@/lib/supabase';

export const runtime = 'nodejs';
export const maxDuration = 60;

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * POST /api/receipts/:id/analyze  (관리자 · AI 분석)
 * 등록된 영수증 사진을 서버 AI로 읽어 ai_raw에 저장한다. 사원이 입력한 값은 바꾸지 않는다.
 * 휴대폰 자동 입력 기록(ai_raw.source='mobile', 사원 확인 기록 포함)은 ai_raw.mobile에 그대로 남긴다.
 * 지역·해외 품목·주소는 비어 있을 때만 채운다. 이후 GET /api/verify/:id 가 이 판독값으로 비교한다.
 * → { ok, message?, regionCity }
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = denyUnlessAdmin(req);
    if (denied) return denied;
    const { id } = await params;
    if (!UUID.test(id)) return fail('잘못된 영수증 번호예요.', 404);
    const db = supabaseAdmin();
    const { data: r, error } = await db.from('receipts').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!r) return fail('영수증을 찾을 수 없어요.', 404);

    const res = await analyzeStored(r.image_path);
    if (!res.ok) return NextResponse.json({ ok: false, message: res.message ?? '영수증을 읽지 못했어요.', reason: res.reason });

    const old = r.ai_raw as { source?: string; mobile?: unknown; mobilePayment?: unknown } | null;
    // 휴대폰 판독·확인 기록은 mobile에, 사원이 확인한 포인트 결제내역(mobilePayment)은 그대로 둔다
    const { mobilePayment, ...rest } = old ?? {};
    const mobile = rest.source === 'mobile' ? rest : rest.mobile ?? null;
    const f = res.fields;
    const patch: Record<string, unknown> = {
      ai_raw: { source: 'web', at: new Date().toISOString(), model: aiInfo(), fields: f, confidence: res.confidence, checks: res.checks, mobile, ...(mobilePayment ? { mobilePayment } : {}) },
      ai_status: 'done',
    };
    if (!r.region_city && res.regionCity) patch.region_city = res.regionCity;
    if (!r.address && f.address) patch.address = f.address;
    if (f.isForeign && !r.is_foreign) patch.is_foreign = true;
    if (f.isForeign && !r.currency && f.currency) patch.currency = f.currency;
    if (!(Array.isArray(r.items) && r.items.length) && f.items?.length) patch.items = f.items;

    const { error: uErr } = await db.from('receipts').update(patch).eq('id', id);
    if (uErr) throw uErr;
    await db.from('audit_logs').insert({ receipt_id: id, actor: 'admin', action: 'ai_read', before: { ai_raw: r.ai_raw }, after: { ai_raw: patch.ai_raw } });
    return NextResponse.json({ ok: true, regionCity: (patch.region_city as string) ?? r.region_city ?? null });
  } catch (e) {
    if (e instanceof PhotoError) return fail(e.message, e.status);
    return serverError(e);
  }
}
