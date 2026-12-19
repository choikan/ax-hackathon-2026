import { NextResponse } from 'next/server';

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function serverError(e: unknown) {
  // 오류 본문에는 원본 데이터/쿼리가 포함될 수 있어 로깅하지 않는다.
  console.error('API processing failed', e instanceof Error ? e.name : 'unknown');
  const msg = e instanceof Error && e.message.startsWith('서버 설정 오류') ? e.message : '서버에서 처리하지 못했어요. 잠시 후 다시 시도해 주세요.';
  return NextResponse.json({ error: msg }, { status: 500 });
}

/** 숫자 문자열 "12,000" → 12000. 비어 있으면 null (0으로 채우지 않는다) */
export function toInt(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function digits(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\D/g, '');
  return s || null;
}
