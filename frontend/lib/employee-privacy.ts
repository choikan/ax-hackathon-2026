import { createHmac } from 'node:crypto';

/**
 * 조직도의 직원 이름을 API 응답과 DB에 어떻게 넣을지 정한다. 화면은 받은 이름을 그대로 보여 준다.
 * - 기본: 가린 이름과 구분 코드만 쓴다 (부서번호:홍**-코드). 로그인 없는 공개 주소용
 * - SHOW_EMPLOYEE_NAMES=1: 전체 이름을 쓴다 (부서번호:홍길동). 주소를 아는 누구나 이름을 볼 수 있다
 */
export type OrgPerson = { deptSeq: number; dept: string; name: string };

export const maskName = (name: string) => name.trim().slice(0, 1) + '**';

/** 같은 사람은 항상 같은 ID. 비밀키를 섞어 이름을 넣어 보며 맞춰 볼 수 없게 한다 */
export function employeeIdOf(p: OrgPerson, secret: string) {
  const code = createHmac('sha256', secret).update(`${p.deptSeq}:${p.name}`).digest('hex').slice(0, 8);
  return `${p.deptSeq}:${maskName(p.name)}-${code}`;
}

export const fullNames = () => process.env.SHOW_EMPLOYEE_NAMES === '1';

/** 이름 또는 부서를 두 글자 이상 입력해야 찾는다. 전체 목록은 주지 않는다 */
export function searchPeople(people: OrgPerson[], q: string, secret: string, full = fullNames()) {
  const s = q.trim();
  if (s.length < 2) return [];
  return people
    .filter((p) => p.name.includes(s) || p.dept.includes(s))
    .slice(0, 30)
    .map((p) => (full
      ? { employeeId: `${p.deptSeq}:${p.name}`, name: p.name, dept: p.dept }
      : { employeeId: employeeIdOf(p, secret), name: maskName(p.name), dept: p.dept }));
}
