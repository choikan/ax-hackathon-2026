import { NextResponse } from 'next/server';
import { proxyList } from '@/lib/lookup';
import type { EmployeeLookup } from '@/lib/types';

export const runtime = 'nodejs';

// 임시 데이터(가상 인물). 제공 API가 연결되면 쓰지 않는다.
const MOCK: EmployeeLookup[] = [
  { employeeId: 'demo-employee', name: '데모사원', dept: '재무회계팀' },
  { employeeId: '900001', name: '가상직원1', dept: 'SW개발1팀' },
  { employeeId: '900002', name: '가상직원2', dept: '생산기술2팀' },
  { employeeId: '900003', name: '가상직원3', dept: 'P&C팀' },
];

/** GET /api/lookup/employees?q=이름 → { items: EmployeeLookup[], mock } */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim();
  const out = await proxyList<EmployeeLookup>({
    url: process.env.EMPLOYEE_API_URL,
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
