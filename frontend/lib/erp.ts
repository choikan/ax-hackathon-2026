import 'server-only';
import { dataMode } from './access';
import { searchPeople, type OrgPerson } from './employee-privacy';
import type { EmployeeLookup, ProjectLookup } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * 해커톤 제공 ERP API (읽기 전용). 주소·키는 서버 환경변수에만 둔다 — 브라우저로 보내지 않는다.
 *   ERP_API_URL = https://….trycloudflare.com   (임시 터널이라 바뀔 수 있음)
 *   ERP_API_KEY = 학생용 키 (X-API-Key 헤더)
 * 조직도에는 실제 직원 이름이 있으므로 서버 안에서만 쓰고, 응답에는 가린 이름만 넣는다 (employee-privacy.ts).
 */
export const erpEnabled = () => dataMode() === 'private' && !!(process.env.ERP_API_URL && process.env.ERP_API_KEY);

async function erpGet(path: string, params: Record<string, string> = {}): Promise<any> {
  const u = new URL(path, process.env.ERP_API_URL!.replace(/\/?$/, '/'));
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const res = await fetch(u, {
    headers: { 'X-API-Key': process.env.ERP_API_KEY!, accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`ERP API ${path} HTTP ${res.status}`);
  return res.json();
}

type Dept = { DeptSeq: number; DeptName: string; employees?: { EmpName: string }[]; children?: Dept[] };

/** GET /org-chart → 직원 검색 결과. 사번이 없어 '부서번호:가린이름-코드'를 ID로 쓴다 */
export async function erpEmployees(q: string): Promise<EmployeeLookup[]> {
  const tree: Dept[] = await erpGet('org-chart');
  const out: OrgPerson[] = [];
  const walk = (d: Dept) => {
    for (const e of d.employees ?? []) {
      if (e?.EmpName) out.push({ deptSeq: d.DeptSeq, dept: d.DeptName ?? '', name: e.EmpName });
    }
    (d.children ?? []).forEach(walk);
  };
  (Array.isArray(tree) ? tree : []).forEach(walk);
  return searchPeople(out, q, process.env.ERP_API_KEY!);
}

/**
 * GET /projects/search?q= (q는 2~50자, 최대 10건). 진행 중(ISComplete=0) 프로젝트를 먼저.
 * 검색어 없이 목록이 필요하면(모바일 선택 상자) 프로젝트 번호 접두어로 최근 건을 가져온다.
 */
export async function erpProjects(q: string): Promise<ProjectLookup[]> {
  const s = q.trim().slice(0, 50);
  const data = await erpGet('projects/search', { q: s.length >= 2 ? s : process.env.ERP_PROJECT_DEFAULT_Q || 'CSP', limit: '10' });
  const items: any[] = Array.isArray(data) ? data : (data?.items ?? []);
  return items
    .filter((p) => p?.PJTNo && p?.PJTName)
    .sort((a, b) => Number(a.ISComplete === '1') - Number(b.ISComplete === '1'))
    .map((p) => ({ projectId: String(p.PJTNo), name: `${p.PJTName} (${p.PJTNo})` }));
}

/** GET /org-chart → 부서번호 → 부서명 (사원 ID '부서번호:이름'에서 부서를 찾을 때) */
export async function erpDepts(): Promise<Record<string, string>> {
  const tree: Dept[] = await erpGet('org-chart');
  const out: Record<string, string> = {};
  const walk = (d: Dept) => {
    out[String(d.DeptSeq)] = d.DeptName;
    (d.children ?? []).forEach(walk);
  };
  (Array.isArray(tree) ? tree : []).forEach(walk);
  return out;
}
