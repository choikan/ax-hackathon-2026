'use client';
// 웹 화면 데이터 읽기. 실제 API(A·C)가 기본이고, ?mock=1 이거나 NEXT_PUBLIC_WEB_MOCK=1 이면 임시 데이터를 쓴다.
import type { Account, ReceiptRow, VerifyResult } from '@/lib/types';
import { MOCK_ACCOUNTS, MOCK_PROJECTS, mockConfirm, mockRows, mockVerify } from './mock';

const MOCK_KEY = 'ax-web-mock';

export function isMock(): boolean {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(window.location.search).get('mock');
  if (q === '1') sessionStorage.setItem(MOCK_KEY, '1');
  if (q === '0') sessionStorage.removeItem(MOCK_KEY);
  return process.env.NEXT_PUBLIC_WEB_MOCK === '1' || sessionStorage.getItem(MOCK_KEY) === '1';
}
export function setMock(on: boolean) {
  if (on) sessionStorage.setItem(MOCK_KEY, '1');
  else sessionStorage.removeItem(MOCK_KEY);
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error || '불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
  return body as T;
}

export async function fetchReceipts(params: { employeeId?: string } = {}): Promise<ReceiptRow[]> {
  if (isMock()) {
    const all = mockRows();
    return params.employeeId ? all.filter((r) => r.employeeId === params.employeeId) : all;
  }
  const sp = new URLSearchParams();
  if (params.employeeId) sp.set('employeeId', params.employeeId);
  return getJson<ReceiptRow[]>(`/api/receipts?${sp}`);
}

export async function fetchReceipt(id: string): Promise<ReceiptRow> {
  if (isMock()) {
    const r = mockRows().find((x) => x.id === id);
    if (!r) throw new Error('영수증을 찾을 수 없어요.');
    return r;
  }
  return getJson<ReceiptRow>(`/api/receipts/${id}`);
}

/**
 * 전표 비교 결과. C의 GET /api/verify/:id 가 VerifyResult를 돌려준다고 가정 (미정: C와 확인).
 * 아직 없으면 null → 화면은 규칙 검산만 보여 준다.
 */
export async function fetchVerify(r: ReceiptRow): Promise<VerifyResult | null> {
  if (isMock()) return mockVerify(r);
  try {
    const res = await fetch(`/api/verify/${r.id}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = await res.json();
    return body && Array.isArray(body.checks) ? (body as VerifyResult) : null;
  } catch {
    return null;
  }
}

/** 관리자 · AI 분석: 등록된 사진을 서버 AI로 읽어 저장 (POST /api/receipts/:id/analyze). 사원 입력값은 바꾸지 않는다 */
export async function analyzeReceipt(id: string): Promise<{ ok: boolean; message?: string; reason?: string }> {
  if (isMock()) return { ok: false, message: '예시 데이터에서는 AI를 부르지 않아요.' };
  return getJson<{ ok: boolean; message?: string; reason?: string }>(`/api/receipts/${id}/analyze`, { method: 'POST' });
}

export async function confirmReceipts(ids: string[], actor = 'admin'): Promise<void> {
  if (isMock()) return mockConfirm(ids);
  await getJson('/api/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, actor }) });
}

// ---- 이 브라우저 탭에서의 검토 기록 (sessionStorage). 서버에는 검증 확인 기록(audit_logs)만 남는다 ----
const SAMPLED_KEY = 'ax-sampled';
const TIMES_KEY = 'ax-times';
function readList<T>(key: string): T[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** 정상 판정 건을 사람이 직접 열어 본 기록 (일괄 확인 전 표본 확인) */
export function markSampled(id: string) {
  const list = readList<string>(SAMPLED_KEY);
  if (!list.includes(id)) sessionStorage.setItem(SAMPLED_KEY, JSON.stringify([...list, id]));
}
export const sampledIds = () => readList<string>(SAMPLED_KEY);

/** 상세 화면을 연 뒤 검증 확인까지 걸린 초 (건당 처리 시간 표시용) */
export function recordSeconds(sec: number) {
  if (sec > 0 && sec < 3600) sessionStorage.setItem(TIMES_KEY, JSON.stringify([...readList<number>(TIMES_KEY), Math.round(sec)]));
}
export function timeStats(): { count: number; avg: number } {
  const t = readList<number>(TIMES_KEY);
  return { count: t.length, avg: t.length ? Math.round(t.reduce((a, b) => a + b, 0) / t.length) : 0 };
}

export type Names = { account: Record<string, string>; project: Record<string, string> };

/** 코드 → 이름. 실패하면 빈 표 (화면엔 코드가 그대로 나온다) */
export async function fetchNames(): Promise<Names> {
  if (isMock()) return { account: MOCK_ACCOUNTS, project: MOCK_PROJECTS };
  const account: Record<string, string> = {};
  const project: Record<string, string> = {};
  await Promise.all([
    getJson<Account[]>('/api/accounts')
      .then((list) => list.forEach((a) => { account[a.code] = a.name; a.children.forEach((c) => (account[c.code] = c.name)); }))
      .catch(() => {}),
    getJson<{ items: { projectId: string; name: string }[] }>('/api/lookup/projects')
      .then((r) => r.items?.forEach((p) => (project[p.projectId] = p.name)))
      .catch(() => {}),
  ]);
  return { account, project };
}

/** 엑셀 내보내기: 화면에 보이는 행(월·부서·사원 필터 그대로)을 재무팀 입력목록 양식으로 만든다 */
export async function downloadExcel(params: { label?: string }, rows: ReceiptRow[], names: Names) {
  const res = await fetch('/api/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rows, names, label: params.label }) });
  if (!res.ok) {
    const b = await res.json().catch(() => null);
    throw new Error(b?.error || '엑셀 파일을 만들지 못했어요. 다시 시도해 주세요.');
  }
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') || '';
  const m = /filename\*=UTF-8''([^;]+)/.exec(cd);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = m ? decodeURIComponent(m[1]) : '영수증내역.xlsx';
  a.click();
  URL.revokeObjectURL(a.href);
}

/** 부서번호 → 부서명 (ERP 조직도). 실패하면 빈 표 */
export async function fetchDepts(): Promise<Record<string, string>> {
  if (isMock()) return { '71': '재무회계팀', '12': 'SW개발1팀' };
  try {
    return (await getJson<{ depts: Record<string, string> }>('/api/lookup/depts')).depts ?? {};
  } catch {
    return {};
  }
}

/** 사원 ID '부서번호:이름' → 이름·부서 (ERP 조직도에는 사번이 없어 이 형식을 쓴다) */
export function personOf(employeeId: string, depts: Record<string, string>) {
  const m = /^(\d+):(.+)$/.exec(employeeId ?? '');
  if (m) return { name: m[2], dept: depts[m[1]] ?? `부서 ${m[1]}` };
  return { name: employeeId === 'demo-employee' ? '데모 사원' : employeeId, dept: '-' };
}

export type ReceiptPatch = Partial<Pick<NonNullable<ReceiptRow['fields']>, 'vendor' | 'paidAt' | 'approvalNo' | 'total' | 'taxableSupply' | 'taxFree' | 'vat'>>;

/** 내역 수정: PATCH /api/receipts/:id (값이 바뀌면 검증 상태가 '검증 전'으로 돌아간다) */
export async function updateReceipt(id: string, patch: ReceiptPatch): Promise<ReceiptRow | null> {
  if (isMock()) return null;
  return getJson<ReceiptRow>(`/api/receipts/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
}

/** 내역 삭제: DELETE /api/receipts/:id (사진도 함께 지운다) */
export async function deleteReceipt(id: string): Promise<void> {
  if (isMock()) return;
  await getJson(`/api/receipts/${id}`, { method: 'DELETE' });
}
