import { NextResponse, type NextRequest } from 'next/server';
import { access, dataMode } from './lib/access';

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // 설정 전에도 사용자는 역할 선택 화면을 볼 수 있고 API는 fail closed.
  if (path === '/' && dataMode() === 'locked') return NextResponse.next();
  // 잠김 상태에서 화면 주소로 들어오면 JSON 대신 한국어 안내 화면을 보여 준다
  if (dataMode() === 'locked' && !path.startsWith('/api/')) {
    return new Response(
      '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>준비 중</title>'
      + '<body style="font-family:Pretendard,system-ui,sans-serif;background:#EDF1F6;color:#1f2a44;display:grid;place-items:center;min-height:100vh;margin:0">'
      + '<div style="background:#fff;border-radius:18px;padding:32px;max-width:420px;text-align:center"><h1 style="font-size:20px;color:#003B90">서비스 설정 중이에요</h1>'
      + '<p>데이터 환경(AX_DATA_MODE)이 아직 설정되지 않아 잠겨 있어요. 관리자에게 문의해 주세요.</p></div></body></html>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
    );
  }
  const admin = path.startsWith('/w/admin') || path.startsWith('/w/verify')
    || path.startsWith('/api/confirm') || path.startsWith('/api/verify');
  const result = await access(req, admin);
  if (result instanceof Response) return result;
  const res = NextResponse.next();
  res.headers.set('Cache-Control', 'no-store');
  return res;
}

export const config = {
  matcher: ['/', '/m/:path*', '/w/:path*', '/api/:path*'],
};
