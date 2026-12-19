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

export async function confirmReceipts(ids: string[]): Promise<void> {
  if (isMock()) return mockConfirm(ids);
  await getJson('/api/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids, actor: 'admin' }) });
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

/** 엑셀 내보내기: 실제는 GET /api/export, 임시 데이터는 행을 보내서 파일만 만든다 */
export async function downloadExcel(params: { employeeId?: string; month?: string }, rows: ReceiptRow[], names: Names) {
  const res = isMock()
    ? await fetch('/api/export', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rows, names }) })
    : await fetch(`/api/export?${new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][])}`);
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
