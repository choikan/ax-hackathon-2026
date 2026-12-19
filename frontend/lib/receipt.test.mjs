// 실행: node --test lib/receipt.test.mjs (Node 24) · 값은 모두 지어낸 테스트용
import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidBizNo, checkRules, checkAgainstAi, expenseAmount, overallOf } from './rules.ts';
import { regionOf } from './region.ts';
import { normalizeAi, isReadable } from './parse-ai.ts';

const R = { bizNo: '1234567891', paidAt: '2026-11-03', total: 11000, taxableSupply: 10000, taxFree: 0, vat: 1000 };
const st = (cs, f) => cs.find((c) => c.field === f)?.status;

test('사업자번호 체크섬', () => {
  assert.ok(isValidBizNo('123-45-67891'));
  for (const b of ['1234567890', '123', '', '0000000000']) assert.equal(isValidBizNo(b), false, b);
});
test('금액 규칙', () => {
  assert.equal(overallOf(checkRules(R)), 'ok');
  assert.equal(st(checkRules({ ...R, total: 11001 }), 'rule:sum'), 'mismatch');
  assert.equal(st(checkRules({ ...R, total: 12000 }), 'rule:sum'), 'mismatch');
  assert.equal(st(checkRules({ ...R, total: 11100 }), 'rule:sum'), 'warn');
  assert.equal(st(checkRules({ ...R, total: 10992 }), 'rule:sum'), 'ok');
  assert.equal(st(checkRules({ ...R, vat: 1001 }), 'rule:vat'), 'ok');
  assert.equal(st(checkRules({ ...R, vat: 1002 }), 'rule:vat'), 'mismatch');
  assert.equal(overallOf(checkRules({ ...R, total: 16000, taxFree: 5000 })), 'ok');
  assert.equal(overallOf(checkRules({ ...R, taxableSupply: 0, vat: 0, taxFree: 11000 })), 'ok');
  assert.equal(st(checkRules({ ...R, vat: null }), 'rule:vat'), 'warn');
});
test('비용처리 금액과 해외', () => {
  assert.equal(expenseAmount(R), 10000);
  assert.equal(expenseAmount({ total: 50, isForeign: true }), 50);
  assert.equal(expenseAmount({ total: 50 }), null);
  assert.equal(overallOf(checkRules({ total: 50, vat: 0, isForeign: true })), 'ok');
});
test('AI 값과 다르면 warn', () => {
  const c = checkAgainstAi(R, { fields: { total: 12000, bizNo: '123-45-67891' }, confidence: {} });
  assert.equal(st(c, 'total'), 'warn');
  assert.equal(st(c, 'bizNo'), 'ok');
});
test('지역', () => {
  const cases = {
    '서울특별시 강남구 테헤란로 1': '서울특별시', '서울 중구': '서울특별시', '서울시강남구 역삼동': '서울특별시',
    '경기도 성남시 분당구': '성남시', '경기 군포시 산본로': '군포시', '경기도시흥시 정왕동': '시흥시', '경기도 광주시 오포읍': '광주시',
    '광주시 오포읍': '광주시', '광주시 북구': '광주광역시', '광주광역시 서구': '광주광역시', '부산 기장군 기장읍': '부산광역시',
    '강원특별자치도 홍천군 홍천읍': '홍천군', '제주특별자치도 제주시 연동': '제주시', '제주시 연동': '제주시', '제주 서귀포시': '서귀포시',
    '(06234) 서울 강남구': '서울특별시', '성남시 분당구': '성남시', '세종특별자치시 한누리대로': '세종특별자치시',
    '경상남도 창원시 성산구': '창원시', '': null, '123 Main St': null, '남대문시장길 3': null,
  };
  for (const [a, want] of Object.entries(cases)) assert.equal(regionOf(a), want, a);
});
test('AI 응답 정리', () => {
  const r = normalizeAi({ fields: { bizNo: '123-45-67891', paidAt: '2026.11.3', total: '11,000원', taxFree: null, vat: 1000, approvalNo: '00123' }, confidence: { total: 0.9, taxFree: 0.2, vat: 5 } });
  assert.deepEqual(r.fields, { bizNo: '1234567891', paidAt: '2026-11-03', approvalNo: '00123', total: 11000, vat: 1000, isForeign: false });
  assert.deepEqual(r.confidence, { total: 0.9 });
  assert.deepEqual(normalizeAi({ fields: { paidAt: '2026-02-30', total: '모름', bizNo: '123' } }).fields, { isForeign: false });
  assert.equal(isReadable(normalizeAi({ fields: {} })), false);
  for (const bad of [null, 'x', {}, { fields: [] }]) assert.throws(() => normalizeAi(bad));
});
