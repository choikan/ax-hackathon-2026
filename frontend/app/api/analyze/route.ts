import { NextResponse } from 'next/server';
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

/**
 * POST /api/analyze  { path } 또는 { imagePath }   (path = POST /api/upload 응답의 path)
 * → AnalyzeResponse. AI가 못 읽어도 200 + ok=false 라서 화면은 빈 폼으로 계속 진행하면 된다.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const path = body?.path ?? body?.imagePath; // 모바일(app/m)은 imagePath로 보낸다
    const ext = typeof path === 'string' ? path.match(PATH)?.[1] : undefined;
    if (!ext) return fail('사진을 먼저 올려 주세요.');
    const mimeType = MIME[ext];
    if (!mimeType) return NextResponse.json(failed('HEIC 사진은 자동으로 읽을 수 없어요. 직접 입력하거나 JPG로 다시 올려 주세요.'));

    const { data, error } = await supabaseAdmin().storage.from(BUCKET).download(path);
    if (error || !data) return fail('사진을 찾을 수 없어요. 다시 올려 주세요.', 404);
    const imageBase64 = Buffer.from(await data.arrayBuffer()).toString('base64');

    // 응답 형식이 깨지면 1회만 재시도. 배포 환경의 60초 제한 안에 두 번 다 끝나야 한다.
    const timeoutMs = aiInfo().local ? undefined : 27_000;
    let raw: unknown = null;
    let reason = '영수증에서 금액과 상호를 찾지 못함';
    let result: AiResult | null = null;
    for (let i = 0; i < 2 && !result; i++) {
      try {
        raw = await visionJson({ prompt: RECEIPT_PROMPT, schema: RECEIPT_SCHEMA, imageBase64, mimeType, timeoutMs });
        result = normalizeAi(raw);
      } catch (e) {
        reason = e instanceof AiError ? e.message : 'AI 응답 시간 초과 또는 형식 오류';
        console.error('analyze', e instanceof Error ? e.message : e);
        if (e instanceof AiError && e.message.includes('키가')) break; // 설정 문제는 다시 해도 같다
      }
    }
    if (!result || !isReadable(result)) return NextResponse.json(failed('영수증을 읽지 못했어요. 직접 입력해 주세요.', reason));

    const res: AnalyzeResponse = {
      ok: true,
      ...result,
      expenseAmount: expenseAmount(result.fields),
      regionCity: regionOf(result.fields.address),
      checks: checkRules(result.fields),
      aiRaw: raw,
    };
    return NextResponse.json(res);
  } catch (e) {
    return serverError(e);
  }
}
