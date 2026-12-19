import { NextResponse } from 'next/server';
import { adminCookie, adminRequired, checkCode, COOKIE, isAdmin, rateLimit, realData } from '@/lib/guard';

export const runtime = 'nodejs';

/** GET /api/session → { admin, required, realData } */
export async function GET(req: Request) {
  return NextResponse.json({ admin: isAdmin(req), required: adminRequired(), realData: realData() }, { headers: { 'Cache-Control': 'no-store' } });
}

/** POST /api/session { code } → 관리자 쿠키 발급 (12시간) */
export async function POST(req: Request) {
  const limited = rateLimit(req, 'login', 10);
  if (limited) return limited;
  const body = await req.json().catch(() => null);
  if (!checkCode(body?.code)) return NextResponse.json({ error: '관리자 코드가 맞지 않아요.' }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(adminCookie());
  return res;
}

/** DELETE /api/session → 로그아웃 */
export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set({ name: COOKIE, value: '', path: '/', maxAge: 0 });
  return res;
}
