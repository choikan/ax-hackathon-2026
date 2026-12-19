/**
 * AI 판독 속도·토큰 측정 (개발·발표용). 실제 영수증 사진은 저장소에 넣지 않는다.
 *
 *   cd frontend
 *   NODE_OPTIONS=--conditions=react-server npx tsx scripts/ai-bench.ts 사진1.jpg 사진2.jpg ...
 *
 * - 항상: 사진 줄이기 전후 크기·해상도와 모델별 이미지 토큰 추정치(공식 계산식)를 보여 준다.
 * - .env에 AI 키가 있으면: 같은 사진을 예전 방식(v1: 원본 사진 + 긴 지시문 + 필드별 confidence)과
 *   새 방식(v2: 줄인 사진 + 현재 지시문, Anthropic은 스키마 중복 제거)으로 실제로 불러 건당 시간과 토큰을 비교한다.
 *   마지막에 같은 사진을 한 번 더 읽어 캐시 적중 시간을 잰다.
 */
import { config } from 'dotenv';
import { readFileSync } from 'fs';
import sharp from 'sharp';

config({ path: '../.env' });

const V1_PROMPT_NOTE = '예전 지시문(main 2026-12-19 15시 기준)과 같은 길이·형식';

// 공식 문서의 이미지 토큰 계산식 (추정치)
const est = {
  // gpt-4.1-mini 등: 32px 패치, 최대 1536패치, ×1.62
  openaiMini(w: number, h: number) {
    let p = Math.ceil(w / 32) * Math.ceil(h / 32);
    if (p > 1536) {
      const s = Math.sqrt((1536 * 32 * 32) / (w * h));
      p = Math.floor((w * s) / 32) * Math.floor((h * s) / 32);
    }
    return Math.round(p * 1.62);
  },
  // Claude: 긴 변 1568px·약 1.15MP로 줄인 뒤 w*h/750
  anthropic(w: number, h: number) {
    const s = Math.min(1, 1568 / Math.max(w, h), Math.sqrt(1_150_000 / (w * h)));
    return Math.round((w * s * (h * s)) / 750);
  },
  // Qwen-VL 계열 로컬 모델(추정): 32px당 1토큰, 따로 줄이지 않음
  localVl(w: number, h: number) {
    return Math.ceil(w / 32) * Math.ceil(h / 32);
  },
};

async function main() {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.log('사용법: NODE_OPTIONS=--conditions=react-server npx tsx scripts/ai-bench.ts 사진.jpg ...');
    return;
  }
  const { shrinkImage, visionJson, aiInfo, aiStats } = await import('../lib/ai');
  const { RECEIPT_PROMPT, RECEIPT_SCHEMA } = await import('../lib/receipt-prompt');

  console.log('\n[1] 사진 줄이기 (AI_IMAGE_MAX_PX =', process.env.AI_IMAGE_MAX_PX || 1600, ')');
  console.log('파일 | 원본 해상도 KB | 줄인 해상도 KB | 이미지 토큰 추정 gpt-4.1-mini / Claude / 로컬VL (전→후)');
  const rows: { file: string; buf: Buffer; mime: string }[] = [];
  for (const f of files) {
    const buf = readFileSync(f);
    const mime = f.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
    const a = await sharp(buf).rotate().metadata();
    const small = await shrinkImage(buf, mime);
    const b = await sharp(small.buf).metadata();
    const [aw, ah, bw, bh] = [a.width!, a.height!, b.width!, b.height!];
    console.log(
      `${f.split('/').pop()} | ${aw}x${ah} ${Math.round(buf.length / 1024)} | ${bw}x${bh} ${Math.round(small.buf.length / 1024)} | ` +
        `${est.openaiMini(aw, ah)}→${est.openaiMini(bw, bh)} / ${est.anthropic(aw, ah)}→${est.anthropic(bw, bh)} / ${est.localVl(aw, ah)}→${est.localVl(bw, bh)}`,
    );
    rows.push({ file: f, buf, mime });
  }

  if (!aiInfo().provider) {
    console.log('\nAI 키가 없어 실제 호출은 건너뜁니다. ../.env에 키를 넣으면 실제 시간·토큰을 잽니다.');
    return;
  }
  console.log(`\n[2] 실제 호출 (${aiInfo().model}). v1=${V1_PROMPT_NOTE}`);
  const { V1_PROMPT, V1_SCHEMA } = await import('./ai-bench-v1');
  for (const r of rows) {
    const b64 = r.buf.toString('base64');
    for (const [name, run] of [
      ['v1', () => visionJson({ prompt: V1_PROMPT, schema: V1_SCHEMA, imageBase64: b64, mimeType: r.mime, noCache: true, cacheKey: 'bench-v1', maxTokens: 6000 })],
      ['v2', () => visionJson({ prompt: RECEIPT_PROMPT, schema: RECEIPT_SCHEMA, imageBase64: b64, mimeType: r.mime, cacheKey: RECEIPT_PROMPT })],
      ['v2 캐시', () => visionJson({ prompt: RECEIPT_PROMPT, schema: RECEIPT_SCHEMA, imageBase64: b64, mimeType: r.mime, cacheKey: RECEIPT_PROMPT })],
    ] as const) {
      // v1은 사진을 줄이지 않던 예전 방식이라 줄이기를 끈다
      process.env.AI_IMAGE_SHRINK = name === 'v1' ? '0' : '1';
      try {
        await run();
      } catch (e) {
        console.log(name, '실패', e instanceof Error ? e.message : e);
      }
      const s = aiStats().recent.at(-1)!;
      console.log(`${r.file.split('/').pop()} ${name}: ${s.ms}ms in=${s.inputTokens} out=${s.outputTokens} img=${s.imageKB}KB`);
    }
  }
  console.log('\n요약', JSON.stringify(aiStats(), (k, v) => (k === 'recent' ? undefined : v)));
}

main();
