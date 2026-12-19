import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';

/**
 * 서버 권한 검사 (로그인 없이 쓰는 해커톤용 최소 장치).
 * - ADMIN_CODE 를 설정하면 관리자 API(전체 목록, 검증 확인, 엑셀, 수정·삭제, 전표 비교, AI 읽기)는
 *   /w/login 에서 코드를 넣은 브라우저(httpOnly 쿠키)만 쓸 수 있다.
 * - REAL_DATA=1 은 '사내 검증 환경' 표시. 이때는 ADMIN_CODE 가 없으면 관리자 API를 아예 막고,
 *   승인된 사내 LLM 외의 AI 호출도 막는다(lib/ai.ts).
 * - 둘 다 없으면 공개 데모 환경: 가상 데이터만 넣고 누구나 체험한다.
 */
export const COOKIE = 'ax_admin';
const MAX_AGE = 12 * 60 * 60;

export const realData = () => process.env.REAL_DATA === '1';
const code = () => (process.env.ADMIN_CODE || '').trim();
export const adminRequired = () => !!code() || realData();
const token = (c: string) => createHash('sha256').update('ax-admin:' + c).digest('hex');

function cookieOf(req: Request, name: string) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : '';
}

export function isAdmin(req: Request) {
  if (!adminRequired()) return true; // 공개 데모: 누구나 관리자 화면 체험
  const c = code();
  if (!c) return false; // 실데이터인데 코드가 없으면 아무도 못 쓴다
  const got = Buffer.from(cookieOf(req, COOKIE));
  const want = Buffer.from(token(c));
  return got.length === want.length && timingSafeEqual(got, want);
}

/** 관리자가 아니면 401 응답, 관리자면 null */
export function denyUnlessAdmin(req: Request) {
  if (isAdmin(req)) return null;
  const msg = realData() && !code() ? '서버 설정 오류: 사내 환경에는 ADMIN_CODE를 설정해야 해요.' : '관리자 코드가 필요해요. 관리자 로그인 화면(/w/login)에서 입력해 주세요.';
  return NextResponse.json({ error: msg, needLogin: true }, { status: 401 });
}

export function checkCode(input: unknown) {
  const c = code();
  if (!c || typeof input !== 'string') return false;
  const a = Buffer.from(token(input.trim()));
  const b = Buffer.from(token(c));
  return timingSafeEqual(a, b);
}
export const adminCookie = () => ({ name: COOKIE, value: token(code()), httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/', maxAge: MAX_AGE });

/** 아주 단순한 호출 횟수 제한 (서버 인스턴스 메모리 기준, 분당). 넘으면 429 응답 */
const hits = new Map<string, number[]>();
export function rateLimit(req: Request, name: string, perMinute: number) {
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'local';
  const key = name + ':' + ip;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
  if (list.length >= perMinute) return NextResponse.json({ error: '요청이 너무 많아요. 1분 뒤 다시 시도해 주세요.' }, { status: 429 });
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return null;
}
