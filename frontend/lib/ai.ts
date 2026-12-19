import 'server-only';

/**
 * AI 호출은 전부 이 파일을 거친다. 모델을 바꿀 때는 .env 만 고치면 된다.
 *
 *   AI_PROVIDER = openai | anthropic       (형식. 사내 로컬 LLM도 openai 형식 사용 가능)
 *   AI_BASE_URL = 비우면 공식 주소. 사내 LLM: http://192.168.51.238/llm/v1 (openai 형식)
 *   AI_API_KEY  = 비우면 OPENAI_API_KEY / ANTHROPIC_API_KEY 를 쓴다
 *   AI_MODEL    = 예) gpt-4.1-mini, claude-sonnet-5-5, qwen3.5:27b
 *
 * 사내 로컬 LLM은 사내 Wi-Fi에서만 접속되므로 배포(Vercel)에서는 기존 AI를 쓰고,
 * 시연용 노트북의 .env 만 사내 LLM 값으로 바꾼다.
 */

import { createHash } from 'crypto';

type Provider = 'openai' | 'anthropic';

export type VisionJsonInput = {
  prompt: string; // 지시문 (ai/prompts/receipt-extract.md 내용)
  imageBase64: string; // data: 접두어 없이
  mimeType: string; // image/jpeg 등
  schema?: Record<string, unknown>; // JSON Schema (지원하는 서버에서만 강제)
  maxTokens?: number;
  timeoutMs?: number;
  cacheKey?: string; // 지시문 버전 등. 같은 사진+같은 모델+같은 키면 AI를 다시 부르지 않는다
  noCache?: boolean; // 비공개 영수증 전체 사진처럼 판독값을 메모리에도 남기지 않을 때
};

/** 한 번의 AI 호출 기록 (발표·튜닝용 수치. 사진·응답 내용은 남기지 않는다) */
export type AiCallStat = {
  at: string;
  model: string;
  ms: number; // 대기열 포함 전체 시간
  waitMs: number; // 동시 요청 제한으로 기다린 시간
  inputTokens: number | null;
  outputTokens: number | null;
  imageKB: number; // AI로 보낸 사진 크기
  originalKB: number; // 줄이기 전 사진 크기
  cached: boolean;
  ok: boolean;
};

export class AiError extends Error {}

function cfg() {
  const provider = (process.env.AI_PROVIDER as Provider) || (process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY ? 'anthropic' : 'openai');
  const key =
    process.env.AI_API_KEY || (provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY);
  const base = (process.env.AI_BASE_URL || (provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1')).replace(/\/$/, '');
  const model = process.env.AI_MODEL || (provider === 'anthropic' ? 'claude-sonnet-5-5' : 'gpt-4.1-mini');
  if (!key) throw new AiError('AI 키가 설정되지 않았어요. 직접 입력해 주세요.');
  return { provider, key, base, model, isLocal: /192\.168\.|localhost|127\.0\.0\.1/.test(base) };
}

/** 응답 문자열에서 JSON 객체만 꺼낸다 (```json 감싸기, 앞뒤 설명 대비) */
export function parseJsonLoose(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const s = t.indexOf('{');
    const e = t.lastIndexOf('}');
    if (s >= 0 && e > s) return JSON.parse(t.slice(s, e + 1));
    throw new AiError('AI 응답을 읽지 못했어요.');
  }
}

// ---------- 속도·토큰 절약 장치 ----------
// 1) 사진 줄이기: 영수증 글자는 긴 변 1600px이면 충분하다. 원본(최대 2000px·10MB)을 그대로 보내면
//    업로드 시간과 이미지 토큰만 늘어난다. 사내 LLM은 AI_IMAGE_MAX_PX=1280 처럼 더 줄일 수 있다.
// 2) 결과 캐시: 같은 사진(SHA-256)+같은 모델+같은 지시문이면 저장된 결과를 바로 돌려준다.
// 3) 동시 요청 제한: 사내 LLM은 한 번에 여러 건을 받으면 모두 느려지거나 끊긴다. 기본 2건씩 줄 세운다.

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

/** 사진을 AI용으로 줄인다 (방향 보정 → 긴 변 제한 → JPEG). 실패하면 원본 그대로 */
export async function shrinkImage(buf: Buffer, mimeType: string, maxPx = num(process.env.AI_IMAGE_MAX_PX, 1600)) {
  if (process.env.AI_IMAGE_SHRINK === '0') return { buf, mimeType }; // 끄기 (비교 측정용)
  try {
    const sharp = (await import('sharp')).default;
    const img = sharp(buf, { failOn: 'none' }).rotate();
    const meta = await img.metadata();
    const w = meta.width ?? 0, h = meta.height ?? 0;
    const big = Math.max(w, h) > maxPx;
    // 이미 작은 JPEG이면 다시 압축하지 않는다 (화질만 손해)
    if (!big && mimeType === 'image/jpeg' && buf.length < 400 * 1024) return { buf, mimeType };
    const out = await img
      .resize({ width: maxPx, height: maxPx, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: num(process.env.AI_IMAGE_QUALITY, 82) })
      .toBuffer();
    return out.length < buf.length ? { buf: out, mimeType: 'image/jpeg' } : { buf, mimeType };
  } catch (e) {
    console.error('shrinkImage', e instanceof Error ? e.message : e);
    return { buf, mimeType };
  }
}

const CACHE_MAX = 300;
const cache = new Map<string, unknown>();
const inflight = new Map<string, Promise<unknown>>();
const stats: AiCallStat[] = [];

function remember(key: string, value: unknown) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
}
function record(s: AiCallStat) {
  stats.push(s);
  if (stats.length > 200) stats.shift();
  console.log(
    `[ai] ${s.cached ? 'cache' : s.ok ? 'ok' : 'fail'} ${s.ms}ms (대기 ${s.waitMs}ms) in=${s.inputTokens ?? '?'} out=${s.outputTokens ?? '?'} img=${s.originalKB}→${s.imageKB}KB ${s.model}`,
  );
}

/** 최근 AI 호출 수치 요약 (GET /api/ai/stats) */
export function aiStats() {
  const real = stats.filter((s) => s.ok && !s.cached);
  const avg = (f: (s: AiCallStat) => number | null) => {
    const v = real.map(f).filter((x): x is number => typeof x === 'number');
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };
  return {
    calls: stats.length,
    aiCalls: real.length,
    cacheHits: stats.filter((s) => s.cached).length,
    failures: stats.filter((s) => !s.ok).length,
    avgMs: avg((s) => s.ms),
    avgWaitMs: avg((s) => s.waitMs),
    avgInputTokens: avg((s) => s.inputTokens),
    avgOutputTokens: avg((s) => s.outputTokens),
    avgImageKB: avg((s) => s.imageKB),
    avgOriginalKB: avg((s) => s.originalKB),
    recent: stats.slice(-20),
  };
}

// 동시 요청 제한 (프로세스 하나 기준). 사내 LLM 기본 2, 외부 AI 기본 6
let running = 0;
const queue: (() => void)[] = [];
async function slot(limit: number) {
  if (running >= limit) await new Promise<void>((r) => queue.push(r));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

/** 이미지 1장 + 지시문 → JSON 객체. 실패하면 AiError (화면에서는 "직접 입력해 주세요") */
export async function visionJson<T = unknown>(input: VisionJsonInput): Promise<T> {
  const c = cfg();
  // 사내 검증 환경(REAL_DATA=1)에서는 운영진이 승인한 사내 LLM으로만 보낸다. 외부 AI는 서버에서 막는다.
  if (process.env.REAL_DATA === '1' && !c.isLocal && process.env.AI_EXTERNAL_APPROVED !== '1')
    throw new AiError('실제 데이터는 승인된 사내 LLM으로만 보낼 수 있어요. AI_BASE_URL을 사내 LLM으로 바꿔 주세요.');

  const started = Date.now();
  const original = Buffer.from(input.imageBase64, 'base64');
  const key = createHash('sha256')
    .update(original)
    .update(`|${c.provider}|${c.base}|${c.model}|${input.cacheKey ?? input.prompt}`)
    .digest('hex');
  const base = { at: new Date().toISOString(), model: c.model, originalKB: Math.round(original.length / 1024) };
  const useCache = process.env.AI_CACHE !== '0' && !input.noCache;
  if (useCache && cache.has(key)) {
    const v = cache.get(key);
    remember(key, v);
    record({ ...base, ms: Date.now() - started, waitMs: 0, inputTokens: 0, outputTokens: 0, imageKB: 0, cached: true, ok: true });
    return structuredClone(v) as T;
  }
  // 같은 사진을 동시에 두 번 요청하면(두 번 누름 등) 한 번만 부른다
  const pending = inflight.get(key);
  if (pending) return structuredClone(await pending) as T;

  const job = (async () => {
    const limit = num(process.env.AI_CONCURRENCY, c.isLocal ? 2 : 6);
    await slot(limit);
    const waitMs = Date.now() - started;
    const small = await shrinkImage(original, input.mimeType);
    const stat = { ...base, waitMs, imageKB: Math.round(small.buf.length / 1024), inputTokens: null as number | null, outputTokens: null as number | null };
    try {
      const out = await callModel(c, { ...input, imageBase64: small.buf.toString('base64'), mimeType: small.mimeType });
      stat.inputTokens = out.inputTokens;
      stat.outputTokens = out.outputTokens;
      const parsed = parseJsonLoose(out.text);
      if (useCache) remember(key, parsed);
      record({ ...stat, ms: Date.now() - started, cached: false, ok: true });
      return parsed;
    } catch (e) {
      record({ ...stat, ms: Date.now() - started, cached: false, ok: false });
      throw e;
    } finally {
      release();
    }
  })();
  inflight.set(key, job);
  try {
    return structuredClone(await job) as T;
  } finally {
    inflight.delete(key);
  }
}

/** 모델별 호출. 응답 글과 토큰 사용량을 돌려준다 */
async function callModel(c: ReturnType<typeof cfg>, input: VisionJsonInput) {
  const signal = AbortSignal.timeout(input.timeoutMs ?? (c.isLocal ? 120_000 : 45_000));
  const effort = process.env.AI_REASONING_EFFORT || (c.isLocal ? 'none' : ''); // 생각 과정 끄기 = 시간·토큰 절약

  if (c.provider === 'anthropic') {
    const res = await fetch(`${c.base}/v1/messages`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: c.model,
        max_tokens: input.maxTokens ?? 1200,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: input.mimeType, data: input.imageBase64 } },
              // 지시문 안에 응답 모양이 이미 있으므로 스키마를 덧붙이지 않는다 (입력 토큰 절약)
              { type: 'text', text: input.prompt },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new AiError(`AI 호출 실패 (HTTP ${res.status})`);
    const j = await res.json();
    return {
      text: (j.content ?? []).map((b: { text?: string }) => b.text ?? '').join(''),
      inputTokens: j.usage?.input_tokens ?? null,
      outputTokens: j.usage?.output_tokens ?? null,
    };
  }

  const body: Record<string, unknown> = {
    model: c.model,
    // OpenAI 최신 모델은 max_tokens를 받지 않는다. 생각 과정도 이 한도에 포함된다.
    // 사내 LLM은 같은 말을 반복하며 멈추지 않는 경우가 있어 짧게 끊는다 (정상 응답은 300토큰 이내)
    ...(c.isLocal ? { max_tokens: input.maxTokens ?? 1000 } : { max_completion_tokens: input.maxTokens ?? (effort ? 2000 : 6000) }),
    temperature: c.isLocal ? 0 : undefined,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: input.prompt },
          { type: 'image_url', image_url: { url: `data:${input.mimeType};base64,${input.imageBase64}` } },
        ],
      },
    ],
    response_format: input.schema
      ? { type: 'json_schema', json_schema: { name: 'result', schema: input.schema } }
      : { type: 'json_object' },
  };
  if (effort) body.reasoning_effort = effort;
  const res = await fetch(`${c.base}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${c.key}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new AiError(`AI 호출 실패 (HTTP ${res.status})`);
  const j = await res.json();
  return {
    text: j.choices?.[0]?.message?.content ?? '',
    inputTokens: j.usage?.prompt_tokens ?? null,
    outputTokens: j.usage?.completion_tokens ?? null,
  };
}

/** 어떤 AI를 쓰는지 (화면/로그 표시용, 키는 노출하지 않음) */
export function aiInfo() {
  try {
    const c = cfg();
    return { provider: c.provider, model: c.model, local: c.isLocal };
  } catch {
    return { provider: null, model: null, local: false };
  }
}
