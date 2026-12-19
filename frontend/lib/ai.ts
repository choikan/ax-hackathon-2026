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

type Provider = 'openai' | 'anthropic';

export type VisionJsonInput = {
  prompt: string; // 지시문 (ai/prompts/receipt-extract.md 내용)
  imageBase64: string; // data: 접두어 없이
  mimeType: string; // image/jpeg 등
  schema?: Record<string, unknown>; // JSON Schema (지원하는 서버에서만 강제)
  maxTokens?: number;
  timeoutMs?: number;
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

/** 이미지 1장 + 지시문 → JSON 객체. 실패하면 AiError (화면에서는 "직접 입력해 주세요") */
export async function visionJson<T = unknown>(input: VisionJsonInput): Promise<T> {
  const c = cfg();
  // 사내 검증 환경(REAL_DATA=1)에서는 운영진이 승인한 사내 LLM으로만 보낸다. 외부 AI는 서버에서 막는다.
  if (process.env.REAL_DATA === '1' && !c.isLocal && process.env.AI_EXTERNAL_APPROVED !== '1')
    throw new AiError('실제 데이터는 승인된 사내 LLM으로만 보낼 수 있어요. AI_BASE_URL을 사내 LLM으로 바꿔 주세요.');
  const signal = AbortSignal.timeout(input.timeoutMs ?? (c.isLocal ? 120_000 : 45_000));
  let text: string;

  if (c.provider === 'anthropic') {
    const res = await fetch(`${c.base}/v1/messages`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: c.model,
        max_tokens: input.maxTokens ?? 2000,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: input.mimeType, data: input.imageBase64 } },
              { type: 'text', text: input.prompt + (input.schema ? `\n\nJSON 스키마:\n${JSON.stringify(input.schema)}` : '') },
            ],
          },
        ],
      }),
    });
    if (!res.ok) throw new AiError(`AI 호출 실패 (HTTP ${res.status})`);
    const j = await res.json();
    text = (j.content ?? []).map((b: { text?: string }) => b.text ?? '').join('');
  } else {
    const body: Record<string, unknown> = {
      model: c.model,
      // OpenAI 최신 모델은 max_tokens를 받지 않는다. 생각 과정도 이 한도에 포함되므로 넉넉히 준다
      ...(c.isLocal ? { max_tokens: input.maxTokens ?? 2000 } : { max_completion_tokens: input.maxTokens ?? 6000 }),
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
    if (c.isLocal) body.reasoning_effort = 'none'; // 사내 LLM 안내: 생각 과정 끄기
    const res = await fetch(`${c.base}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${c.key}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new AiError(`AI 호출 실패 (HTTP ${res.status})`);
    const j = await res.json();
    text = j.choices?.[0]?.message?.content ?? '';
  }
  return parseJsonLoose(text) as T;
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
