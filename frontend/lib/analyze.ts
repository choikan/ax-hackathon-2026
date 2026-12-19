import 'server-only';
import { AiError, aiInfo, visionJson } from './ai';
import { isReadable, normalizeAi } from './parse-ai';
import { RECEIPT_PROMPT, RECEIPT_SCHEMA } from './receipt-prompt';
import { regionOf } from './region';
import { checkRules, expenseAmount } from './rules';
import { BUCKET, supabaseAdmin } from './supabase';
import type { AiResult, AnalyzeResponse } from './types';

// /api/upload 가 만든 경로만 받는다 (YYYY-MM/sha256.확장자)
const PATH = /^\d{4}-\d{2}\/[0-9a-f]{64}\.(jpg|png|webp|heic|heif)$/;
const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

export function failed(message: string, reason?: string): AnalyzeResponse {
  return { ok: false, message, reason, fields: {}, confidence: {}, expenseAmount: null, regionCity: null, checks: [], aiRaw: null };
}

export class PhotoError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** 다시 해도 같은 결과일 오류(시간 초과, HTTP 오류, 키 없음)인지 */
function retryable(e: unknown) {
  if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) return false;
  return !(e instanceof AiError) || e.message.includes('읽지 못했');
}

/**
 * 영수증 사진 1장 → AI 판독. 응답 모양이 깨졌을 때만 다시 묻는다 (시간 초과를 다시 기다리지 않는다).
 * /api/analyze(휴대폰 직접 분석)와 analyzeStored(저장된 사진)가 같이 쓴다.
 */
export async function readReceipt(imageBase64: string, mimeType: string, timeoutMs: number | undefined, tries: number, noCache = false) {
  let raw: unknown = null;
  let reason = '영수증에서 금액과 상호를 찾지 못함';
  let result: AiResult | null = null;
  for (let i = 0; i < tries && !result; i++) {
    try {
      // 재시도는 캐시를 건너뛴다 (모양이 깨진 응답을 다시 꺼내지 않게)
      raw = await visionJson({ prompt: RECEIPT_PROMPT, schema: RECEIPT_SCHEMA, imageBase64, mimeType, timeoutMs, noCache, cacheKey: (i ? `retry${i}:` : '') + RECEIPT_PROMPT });
      result = normalizeAi(raw);
    } catch (e) {
      reason = e instanceof AiError ? e.message : e instanceof Error && e.name === 'TimeoutError' ? 'AI 응답 시간 초과' : 'AI 응답 형식 오류';
      console.error('analyze', e instanceof Error ? e.message : e);
      if (!retryable(e)) break;
    }
  }
  return { raw, result, reason };
}

/**
 * 저장소에 올라간 영수증 사진을 AI(lib/ai.ts)로 읽는다. /api/analyze 와 관리자 'AI로 사진 읽기'가 같이 쓴다.
 * 사진 경로가 잘못됐거나 사진이 없으면 PhotoError, AI가 못 읽으면 ok=false.
 */
export async function analyzeStored(path: unknown): Promise<AnalyzeResponse> {
  const ext = typeof path === 'string' ? path.match(PATH)?.[1] : undefined;
  if (!ext) throw new PhotoError('사진을 먼저 올려 주세요.');
  const mimeType = MIME[ext];
  if (!mimeType) return failed('HEIC 사진은 자동으로 읽을 수 없어요. 직접 입력하거나 JPG로 다시 올려 주세요.');

  const { data, error } = await supabaseAdmin().storage.from(BUCKET).download(path as string);
  if (error || !data) throw new PhotoError('사진을 찾을 수 없어요. 다시 올려 주세요.', 404);
  const imageBase64 = Buffer.from(await data.arrayBuffer()).toString('base64');

  // 배포 환경의 60초 제한 안에 재시도까지 끝나야 한다.
  const { raw, result, reason } = await readReceipt(imageBase64, mimeType, aiInfo().local ? undefined : 27_000, 2);
  if (!result || !isReadable(result)) return failed('영수증을 읽지 못했어요. 직접 입력해 주세요.', reason);

  return {
    ok: true,
    ...result,
    expenseAmount: expenseAmount(result.fields),
    regionCity: regionOf(result.fields.address),
    checks: checkRules(result.fields),
    aiRaw: raw,
  };
}
