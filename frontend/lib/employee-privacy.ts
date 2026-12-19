import { createHmac } from 'node:crypto';

/**
 * 조직도의 실제 직원 이름을 서버 밖으로 내보내지 않기 위한 처리.
 * 배포 사이트는 로그인이 없으므로, API 응답과 DB에는 가린 이름과 구분 코드만 쓴다.
 * ID는 '부서번호:가린이름-코드' 형식이라 부서별·개인별 합계는 그대로 낼 수 있다.
 */
export type OrgPerson = { deptSeq: number; dept: string; name: string };

export const maskName = (name: string) => name.trim().slice(0, 1) + '**';

/** 같은 사람은 항상 같은 ID. 비밀키를 섞어 이름을 넣어 보며 맞춰 볼 수 없게 한다 */
export function employeeIdOf(p: OrgPerson, secret: string) {
  const code = createHmac('sha256', secret).update(`${p.deptSeq}:${p.name}`).digest('hex').slice(0, 8);
  return `${p.deptSeq}:${maskName(p.name)}-${code}`;
}

/** 이름 또는 부서를 두 글자 이상 입력해야 찾는다. 전체 목록은 주지 않는다 */
export function searchPeople(people: OrgPerson[], q: string, secret: string) {
  const s = q.trim();
  if (s.length < 2) return [];
  return people
    .filter((p) => p.name.includes(s) || p.dept.includes(s))
    .slice(0, 30)
    .map((p) => ({ employeeId: employeeIdOf(p, secret), name: maskName(p.name), dept: p.dept }));
}
