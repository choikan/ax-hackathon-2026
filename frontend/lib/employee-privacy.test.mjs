// 실행: node --import tsx --test lib/employee-privacy.test.mjs (이름은 모두 지어낸 것)
import assert from 'node:assert/strict';
import test from 'node:test';
import { searchPeople } from './employee-privacy.ts';

const people = [
  { deptSeq: 10, dept: '가상개발팀', name: '홍길동' },
  { deptSeq: 10, dept: '가상개발팀', name: '홍길순' },
  { deptSeq: 20, dept: '가상지원팀', name: '임꺽정' },
];

test('응답 어디에도 실명이 없다', () => {
  for (const q of ['홍길동', '홍길', '가상']) {
    const text = JSON.stringify(searchPeople(people, q, 'k'));
    for (const p of people) assert.ok(!text.includes(p.name));
  }
});
test('빈 검색과 한 글자 검색은 목록을 주지 않는다', () => {
  for (const q of ['', ' ', '홍', '팀']) assert.deepEqual(searchPeople(people, q, 'k'), []);
});
test('같은 사람은 같은 ID, 가린 이름이 같아도 다른 사람은 다른 ID', () => {
  const [a, b] = searchPeople(people, '홍길', 'k');
  assert.equal(a.name, b.name);
  assert.notEqual(a.employeeId, b.employeeId);
  assert.equal(searchPeople(people, '홍길동', 'k')[0].employeeId, a.employeeId);
  assert.notEqual(searchPeople(people, '홍길동', 'other')[0].employeeId, a.employeeId);
  assert.match(a.employeeId, /^10:홍\*\*-[0-9a-f]{8}$/);
});
test('설정을 켜면 전체 이름, 두 글자 조건은 그대로', () => {
  assert.deepEqual(searchPeople(people, '홍길동', 'k', true), [{ employeeId: '10:홍길동', name: '홍길동', dept: '가상개발팀' }]);
  assert.deepEqual(searchPeople(people, '홍', 'k', true), []);
});
