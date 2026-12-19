import { access } from '@/lib/access';
import { NextResponse } from 'next/server';
import { proxyList } from '@/lib/lookup';
import { erpEnabled, erpProjects } from '@/lib/erp';
import type { ProjectLookup } from '@/lib/types';

export const runtime = 'nodejs';

// 임시 데이터(가상 프로젝트). 제공 API가 연결되면 쓰지 않는다.
const MOCK: ProjectLookup[] = [
  { projectId: 'P-DEMO-01', name: '[임시] A사 검사기 셋업' },
  { projectId: 'P-DEMO-02', name: '[임시] B사 외관검사기 AS' },
  { projectId: 'P-DEMO-03', name: '[임시] 사내 공통' },
];

/** GET /api/lookup/projects?q=검색어 → { items: ProjectLookup[], mock } */
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim();
  // 해커톤 ERP API가 설정돼 있으면 그것을 쓰고, 실패하면 아래 임시 목록으로 (mock: true 표시)
  if (erpEnabled()) {
    try {
      return NextResponse.json({ items: await erpProjects(q), mock: false, source: 'erp' });
    } catch (e) {
      console.error('erp lookup failed', e);
    }
  }
  const out = await proxyList<ProjectLookup>({
    url: undefined,
    q,
    mock: MOCK,
    match: (x, s) => x.name.includes(s) || x.projectId.includes(s),
    pick: (x) => {
      const id = x.projectId ?? x.project_id ?? x.code ?? x.id;
      const name = x.name ?? x.projectName ?? x.project_name;
      if (id === undefined || !name) return null;
      return { projectId: String(id), name: String(name) };
    },
  });
  return NextResponse.json(out);
}
