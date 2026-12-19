// 포인트 회계 기준 (2026-12-19 멘토링) 시나리오 테스트. 숫자는 모두 예시 값이다.
//   비용 인정 결제금액 = 포인트 차감 전 구매금액 − 사용 포인트
//   비용처리 금액     = 비용 인정 결제금액 − 영수증 부가세
import test from "node:test";
import assert from "node:assert/strict";
import { pointCalc } from "./domestic";
import { normalizeAi } from "./parse-ai";
import { checkRules, expenseAmount, overallOf } from "./rules";
import { toDbRow, toApiRow } from "./receipts";
import { buildChecks, fromReceipt, fromVoucher, pickVoucher } from "./verify";

const base = { vendor: "테스트상점", bizNo: "1234567891", paidAt: "2026-12-01", taxableSupply: 10000, taxFree: 0, vat: 1000 };
const voucher = (total: number, expense: number, extra: Record<string, unknown> = {}) =>
  fromVoucher({ id: "v", voucher_no: "V-1", vendor: base.vendor, biz_no: base.bizNo, paid_at: base.paidAt, total, taxable_supply: 10000, tax_free: 0, vat: 1000, raw: { expenseAmount: expense }, ...extra });
const notOk = (r: ReturnType<typeof buildChecks>) => r.checks.filter((c) => c.status !== "ok");

test("1. 포인트를 사용하지 않은 영수증: 총액 − 부가세, 3단계 모두 정상", async () => {
  const entry = { ...base, total: 11000 };
  assert.equal(expenseAmount(entry), 10000);
  assert.equal(overallOf(checkRules(entry)), "ok");
  const row = toDbRow(entry);
  assert.equal((await toApiRow({ ...row, expense_amount: 10000 })).expenseAmount, 10000);
  const r = buildChecks("t", fromReceipt(row), null, voucher(11000, 10000));
  assert.deepEqual(notOk(r), []);
  assert.equal(r.overall, "ok");
});

test("2. 포인트를 결제수단으로 쓴 영수증: 11,000 − 2,000 − 부가세 1,000 = 8,000", async () => {
  const entry = { ...base, total: 11000, pointsUsed: 2000, pointMode: "split" as const, cardPaid: 9000 };
  assert.deepEqual(pointCalc(entry), { gross: 11000, points: 2000, paid: 9000, expense: 8000 });
  assert.equal(expenseAmount(entry), 8000);
  assert.equal(overallOf(checkRules(entry)), "ok");
  const row = toDbRow(entry);
  assert.equal(row.verify_status, undefined);
  assert.equal((await toApiRow({ ...row, expense_amount: 10000 })).expenseAmount, 8000);
  const me = fromReceipt(row);
  const v = voucher(9000, 8000);
  assert.equal(pickVoucher(me, [voucher(11000, 10000, { id: "other", paid_at: "2026-11-01" }), v])?.id, "v");
  const r = buildChecks("t", me, null, v);
  assert.deepEqual(notOk(r), []);
  assert.equal(r.checks.find((c) => c.field === "total")?.receipt, 9000);
});

test("3. 포인트 차감 후 금액만 표시된 영수증: 다시 빼지 않는다 (9,000 − 1,000 = 8,000)", () => {
  const entry = { ...base, total: 9000, pointsUsed: 2000, pointMode: "discount" as const, cardPaid: 9000 };
  assert.deepEqual(pointCalc(entry), { gross: 11000, points: 2000, paid: 9000, expense: 8000 });
  assert.equal(expenseAmount(entry), 8000);
  // 공급가액+부가세 = 11,000 = 포인트 차감 전 금액 → 합계 검증 정상
  assert.equal(checkRules(entry).find((c) => c.field === "rule:sum")?.status, "ok");
  assert.equal(overallOf(checkRules(entry)), "ok");
  const r = buildChecks("t", fromReceipt(toDbRow(entry)), null, voucher(9000, 8000));
  assert.deepEqual(notOk(r), []);
  // AI가 차감 후 금액을 '결제수단(split)'으로 잘못 분류하면 이중 차감(7,000/6,000) 대신 확인 필요
  const confused = { ...entry, pointMode: "split" as const };
  assert.equal(checkRules(confused).find((c) => c.field === "rule:sum")?.status, "warn");
  assert.notEqual(overallOf(checkRules(confused)), "ok");
  assert.equal(toDbRow(confused).verify_status, "warn");
  assert.notEqual(buildChecks("t", fromReceipt(toDbRow(confused)), null, voucher(9000, 8000)).overall, "ok");
});

test("4. 면세금액과 포인트가 함께 있는 영수증", () => {
  // 과세 10,000 + 부가세 1,000 + 면세 3,000 = 14,000, 포인트 2,000 → 결제 12,000, 비용 11,000
  const entry = { ...base, taxFree: 3000, total: 14000, pointsUsed: 2000, pointMode: "split" as const, cardPaid: 12000 };
  assert.equal(expenseAmount(entry), 11000);
  assert.equal(overallOf(checkRules(entry)), "ok");
  const after = { ...entry, total: 12000, pointMode: "discount" as const };
  assert.equal(expenseAmount(after), 11000);
  assert.equal(overallOf(checkRules(after)), "ok");
  const v = voucher(12000, 11000, { tax_free: 3000 });
  assert.deepEqual(notOk(buildChecks("t", fromReceipt(toDbRow(entry)), null, v)), []);
  assert.deepEqual(notOk(buildChecks("t", fromReceipt(toDbRow(after)), null, v)), []);
});

test("5. AI가 포인트 금액을 못 읽거나 잘못 읽은 영수증은 확인 필요", () => {
  // 원화 환산이 없는 P 단위 → 금액 없음 + review
  const unread = normalizeAi({ fields: { ...base, total: 11000, pointsUsed: "2,000P", pointMode: "split" } }).fields;
  assert.equal(unread.pointsUsed, undefined);
  assert.equal(unread.pointMode, "review");
  assert.equal(expenseAmount(unread), null);
  assert.equal(overallOf(checkRules(unread)), "warn");
  // 금액은 읽었지만 구분이 없음 → review
  const noMode = normalizeAi({ fields: { ...base, total: 11000, pointsUsed: 2000 } }).fields;
  assert.equal(noMode.pointMode, "review");
  assert.equal(expenseAmount(noMode), null);
  // 포인트를 3,000으로 잘못 읽음 → 카드 승인금액 9,000과 안 맞아 확인 필요
  const wrong = { ...base, total: 11000, pointsUsed: 3000, pointMode: "split" as const, cardPaid: 9000 };
  assert.equal(checkRules(wrong).find((c) => c.field === "pointsUsed")?.status, "warn");
  assert.equal(toDbRow(wrong).verify_status, "warn");
  const r = buildChecks("t", fromReceipt(toDbRow(wrong)), null, voucher(9000, 8000));
  assert.equal(r.overall, "mismatch"); // 전표 9,000 vs 11,000−3,000=8,000
  // 구분 불확실 건은 전표가 같아도 정상으로 넘기지 않는다
  const unsure = buildChecks("t", fromReceipt(toDbRow({ ...base, total: 11000, pointsUsed: 2000, pointMode: "review" })), null, voucher(9000, 8000));
  assert.notEqual(unsure.overall, "ok");
  assert.match(unsure.checks.find((c) => c.field === "total")?.message ?? "", /확인 필요/);
});

test("6. ERP에 포인트가 반영되지 않은 전표는 불일치 + 수정 권장값", () => {
  const entry = { ...base, total: 11000, pointsUsed: 2000, pointMode: "split" as const, cardPaid: 9000 };
  const r = buildChecks("t", fromReceipt(toDbRow(entry)), null, voucher(11000, 10000));
  assert.equal(r.overall, "mismatch");
  const total = r.checks.find((c) => c.field === "total")!;
  assert.equal(total.status, "mismatch");
  assert.match(total.message!, /포인트 2,000원이 반영되지 않았어요/);
  assert.match(total.message!, /9,000원/);
  const exp = r.checks.find((c) => c.field === "expenseAmount")!;
  assert.equal(exp.status, "mismatch");
  assert.match(exp.message!, /수정 권장값 8,000원/);
});

test("포인트 기준이 없는 예외: 포인트가 부가세보다 커서 비용이 음수면 확인 필요", () => {
  const entry = { ...base, total: 11000, pointsUsed: 10500, pointMode: "split" as const, cardPaid: 500 };
  assert.equal(expenseAmount(entry), null);
  assert.equal(toDbRow(entry).verify_status, "warn");
});
