/**
 * 해커톤용 분리 환경. 공개 demo는 가상 DB에만 접근한다.
 * private은 배포를 사내망/HTTPS로 제한하고 사원별·재무팀별 계정을 서버에서 설정한다.
 * 실제 운영은 기업 SSO와 DB RLS 기반 권한으로 전환해야 한다.
 */
export type DataMode = 'demo' | 'private' | 'locked';
export type Access = { mode: 'demo' | 'private'; role: 'admin' | 'employee'; actor: string; employeeId?: string };
type Credential = { username: string; password: string; role: 'admin' | 'employee'; employeeId?: string };

export function dataMode(): DataMode {
  return process.env.AX_DATA_MODE === 'demo' || process.env.AX_DATA_MODE === 'private' ? process.env.AX_DATA_MODE : 'locked';
}

export function databaseConfig() {
  const mode = dataMode();
  if (mode === 'locked') throw new Error('데이터 환경이 설정되지 않았어요.');
  const url = mode === 'demo' ? process.env.AX_DEMO_SUPABASE_URL : process.env.SUPABASE_URL;
  const key = mode === 'demo' ? process.env.AX_DEMO_SUPABASE_SERVICE_ROLE_KEY : process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('전용 데이터베이스 설정을 확인해 주세요.');
  if (mode === 'demo' && process.env.SUPABASE_URL &&
      new URL(url).origin === new URL(process.env.SUPABASE_URL).origin) {
    throw new Error('공개 데모는 실데이터 DB와 분리해야 합니다.');
  }
  return { url, key };
}

function credentials(): Credential[] {
  try {
    const rows: unknown = JSON.parse(process.env.AX_PRIVATE_USERS_JSON || '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter((x): x is Credential => x && typeof x.username === 'string' && /^[\w.-]{1,64}$/.test(x.username)
      && typeof x.password === 'string' && x.password.length >= 24 &&
      (x.role === 'admin' || (x.role === 'employee' && typeof x.employeeId === 'string' && !!x.employeeId)));
  } catch { return []; }
}
async function sameSecret(a: string, b: string) {
  const encoder = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(s)))));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
function deny(status: number, message: string, challenge = false) {
  return new Response(JSON.stringify({ error: message }), {
    status, headers: { ...headers, ...(challenge ? { 'WWW-Authenticate': 'Basic realm="AX private", charset="UTF-8"' } : {}) },
  });
}
export async function access(req: Request, admin = false): Promise<Access | Response> {
  const mode = dataMode();
  if (mode === 'locked') return deny(503, '데이터 환경이 설정되지 않았어요. 관리자에게 문의하세요.');
  // 같은 출처 브라우저 요청 이외의 변경 요청을 허용하지 않는다.
  const url = new URL(req.url);
  const origin = req.headers.get('origin');
  if (origin && origin !== url.origin) return deny(403, '다른 출처의 요청은 허용되지 않아요.');
  if (req.headers.get('sec-fetch-site') === 'cross-site' && /^(POST|PATCH|DELETE|PUT)$/i.test(req.method)) {
    return deny(403, '다른 사이트의 변경 요청은 허용되지 않아요.');
  }
  if (mode === 'demo') return { mode, role: 'admin', actor: 'public-demo' };
  if (url.protocol !== 'https:' && !['localhost','127.0.0.1','[::1]'].includes(url.hostname)) {
    return deny(403, '사내 전용 사이트는 HTTPS 또는 로컬 PC에서 사용하세요.');
  }
  const users = credentials();
  if (!users.length) return deny(503, '사내 전용 접근 계정 설정이 필요해요.');
  try {
    const header = req.headers.get('authorization') ?? '';
    if (header.length > 4096 || !header.startsWith('Basic ')) return deny(401, '사내 계정 인증이 필요해요.', true);
    const decoded = atob(header.slice(6));
    const i = decoded.indexOf(':');
    if (i < 1) return deny(401, '사내 계정 인증이 필요해요.', true);
    const user = users.find((u) => u.username === decoded.slice(0, i));
    if (!user || !await sameSecret(user.password, decoded.slice(i + 1))) return deny(401, '사내 계정 인증이 필요해요.', true);
    if (admin && user.role !== 'admin') return deny(403, '재무팀 관리자 권한이 필요해요.');
    return { mode, role: user.role, actor: user.username, employeeId: user.employeeId };
  } catch { return deny(401, '사내 계정 인증이 필요해요.', true); }
}
export const employeeScope = (a: Access) => a.mode === 'private' && a.role === 'employee' ? a.employeeId : undefined;
export const canReadReceipt = (a: Access, employeeId: string) => employeeScope(a) ? employeeScope(a) === employeeId : true;
export const demoDepts = { '71': '재무회계팀', '12': '개발팀', '13': '생산기술팀', '14': 'P&C팀' };
export function approvedScan() {
  const base = process.env.AI_BASE_URL?.replace(/\/$/, '');
  const approved = process.env.AX_APPROVED_AI_BASE_URL?.replace(/\/$/, '');
  return dataMode() === 'private' && process.env.RECEIPT_FULL_SCAN_AI === '1'
    && process.env.AI_PROVIDER === 'openai' && !!process.env.AI_API_KEY && !!base && base === approved;
}
