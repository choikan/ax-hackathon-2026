import { sensitive } from '@/app/m/privacy';
import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/guard';
import { AiError, aiInfo, visionJson } from '@/lib/ai';
import { fail, serverError } from '@/lib/http';
import { isReadable, normalizeAi } from '@/lib/parse-ai';
import { RECEIPT_PROMPT, RECEIPT_SCHEMA } from '@/lib/receipt-prompt';
import { regionOf } from '@/lib/region';
import { checkRules, expenseAmount } from '@/lib/rules';
import { BUCKET, supabaseAdmin } from '@/lib/supabase';
import type { AiResult, AnalyzeResponse } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

// /api/upload 가 만든 경로만 받는다 (YYYY-MM/sha256.확장자)
const PATH = /^\d{4}-\d{2}\/[0-9a-f]{64}\.(jpg|png|webp|heic|heif)$/;
const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

function failed(message: string, reason?: string): AnalyzeResponse {
  return { ok: false, message, reason, fields: {}, confidence: {}, expenseAmount: null, regionCity: null, checks: [], aiRaw: null };
}

function fullScanEnabled() {
  return process.env.RECEIPT_FULL_SCAN_AI === '1' && !!aiInfo().provider;
}
export function GET() {
  return NextResponse.json({fullScan:fullScanEnabled()}, {headers:{'Cache-Control':'no-store'}});
}

// 촬영 이미지는 저장 전 한 번만 분석한다. 기존 업로드 경로를 사용하는 요청도 지원한다.
export async function POST(req: Request) {
  const limited = rateLimit(req, 'analyze', 20);
  if (limited) return limited;
  try {
    const direct = req.headers.get('content-type')?.startsWith('multipart/form-data');
    let imageBase64:string, mimeType:string;
    if (direct) {
      if (!fullScanEnabled()) return fail('전체 사진 분석 설정이 꺼져 있습니다.',403);
      const form=await req.formData();
      const file=form.get('file');
      if (!(file instanceof File) || file.type!=='image/jpeg' || file.size===0 || file.size>4*1024*1024)
        return fail('분석 사진을 확인해 주세요.');
      mimeType=file.type;
      imageBase64=Buffer.from(await file.arrayBuffer()).toString('base64');
    } else {
      const body = await req.json().catch(() => null);
      const path = body?.path ?? body?.imagePath;
      const ext = typeof path === 'string' ? path.match(PATH)?.[1] : undefined;
      if (!ext) return fail('사진을 먼저 올려 주세요.');
      mimeType = MIME[ext];
      if (!mimeType) return NextResponse.json(failed('지원하지 않는 사진 형식입니다.'));
      const { data, error } = await supabaseAdmin().storage.from(BUCKET).download(path);
      if (error || !data) return fail('사진을 찾을 수 없어요. 다시 올려 주세요.', 404);
      imageBase64 = Buffer.from(await data.arrayBuffer()).toString('base64');
    }

    // 응답 형식이 깨지면 1회만 재시도. 배포 환경의 60초 제한 안에 두 번 다 끝나야 한다.
    const timeoutMs = direct ? 35_000 : aiInfo().local ? undefined : 27_000;
    let regionCity: string | null = null;
    let raw: unknown = null;
    let reason = '영수증에서 금액과 상호를 찾지 못함';
    let result: AiResult | null = null;
    for (let i = 0; i < (direct ? 1 : 2) && !result; i++) {
      try {
        raw = await visionJson({ prompt: RECEIPT_PROMPT, schema: RECEIPT_SCHEMA, imageBase64, mimeType, timeoutMs });
        result = normalizeAi(raw);
        regionCity = regionOf(result.fields.address);
        if (direct) {
          const f = result.fields;
          delete f.items;
          delete f.address;
          delete f.currency;
          if (f.vendor && sensitive(f.vendor)) delete f.vendor;
          if (f.approvalNo && (sensitive(f.approvalNo) || !/^[a-zA-Z0-9-]{1,11}$/.test(f.approvalNo))) delete f.approvalNo;
        }
      } catch (e) {
        reason = e instanceof AiError ? e.message : 'AI 응답 시간 초과 또는 형식 오류';
        if (!direct) console.error('analyze', e instanceof Error ? e.message : e);
        if (e instanceof AiError && e.message.includes('키가')) break; // 설정 문제는 다시 해도 같다
      }
    }
    if (!result || !isReadable(result)) return NextResponse.json(failed('영수증을 읽지 못했어요. 직접 입력해 주세요.', reason));

    const res: AnalyzeResponse = {
      ok: true,
      ...result,
      expenseAmount: expenseAmount(result.fields),
      regionCity,
      checks: checkRules(result.fields),
      aiRaw: direct ? null : raw,
    };
    return NextResponse.json(res);
  } catch (e) {
    return serverError(e);
  }
}
