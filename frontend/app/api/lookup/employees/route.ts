import { access } from '@/lib/access';
import { NextResponse } from 'next/server';
import { proxyList } from '@/lib/lookup';
import { erpEnabled, erpEmployees } from '@/lib/erp';
import type { EmployeeLookup } from '@/lib/types';

export const runtime = 'nodejs';

// 임시 데이터(가상 인물). 제공 API가 연결되면 쓰지 않는다.
const MOCK: EmployeeLookup[] = [
  { employeeId: 'demo-employee', name: '데모사원', dept: '재무회계팀' },
  { employeeId: '12:가상직원1', name: '가상직원1', dept: '개발팀' },
  { employeeId: '13:가상직원2', name: '가상직원2', dept: '생산기술2팀' },
  { employeeId: '14:가상직원3', name: '가상직원3', dept: 'P&C팀' },
];

/** GET /api/lookup/employees?q=이름 → { items: EmployeeLookup[], mock } */
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim();
  // 해커톤 ERP API가 설정돼 있으면 그것을 쓰고, 실패하면 아래 임시 목록으로 (mock: true 표시)
  if (erpEnabled()) {
    try {
      return NextResponse.json({ items: await erpEmployees(q), mock: false, source: 'erp' });
    } catch (e) {
      console.error('erp lookup failed', e);
    }
  }
  const out = await proxyList<EmployeeLookup>({
    url: undefined,
    q,
    mock: MOCK,
    match: (x, s) => x.name.includes(s) || x.employeeId.includes(s) || (x.dept ?? '').includes(s),
    pick: (x) => {
      const id = x.employeeId ?? x.empNo ?? x.emp_no ?? x.sabun ?? x.id;
      const name = x.name ?? x.employeeName ?? x.emp_name;
      if (id === undefined || !name) return null;
      return { employeeId: String(id).trim(), name: String(name), dept: x.dept ?? x.department ?? x.deptName ?? undefined };
    },
  });
  return NextResponse.json(out);
}
