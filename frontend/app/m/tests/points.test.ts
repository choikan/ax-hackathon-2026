import test from "node:test";
import assert from "node:assert/strict";
import { readLines } from "../read-lines";
import { expense, fields, issue, recognize, save, type Draft } from "../receipt";
import { assessPayment, paymentError, paymentOf } from "../../../lib/domestic";
import { normalizeAi } from "../../../lib/parse-ai";
import { checkRules } from "../../../lib/rules";
const d: Draft = {
  vendor: "테스트가게",
  bizNo: "1234567891",
  paidAt: "2026-12-01",
  approvalNo: "00123456",
  total: "11000",
  taxableSupply: "10000",
  vat: "1000",
  taxFree: "0",
};
const split: Draft = { ...d, cardPaid: "9000", pointsUsed: "2000", pointMode: "split" };
const image = { imageHash: "test", imagePath: "test.jpg" };
test("항목 없음과 명시된 0원은 구분하고 적립·잔액은 제외", () => {
  assert.deepEqual(paymentOf({ earned: 200, balance: 3000 }), {});
  assert.deepEqual(
    paymentOf({ pointsUsed: 0, pointMode: "review", couponDiscount: 0, deposit: 0, cardPaid: null }),
    { pointsUsed: 0, couponDiscount: 0, deposit: 0 },
  );
  assert.equal(assessPayment({ ...fields(d), pointsUsed: 0, couponDiscount: 0 }).review, "");
});
test("할인 후 세액·총액 유지, 두 번 차감하지 않음", () => {
  const f: Draft = {
    ...d,
    total: "9900",
    taxableSupply: "9000",
    vat: "900",
    pointsUsed: "1000",
    pointMode: "discount",
    couponDiscount: "100",
    cardPaid: "9900",
  };
  assert.equal(issue(f), undefined);
  assert.equal(expense(f), 9000);
  assert.equal(assessPayment(fields(f)).review, "");
  assert.equal(fields(f).total, 9900);
});
test("카드와 포인트 복합결제는 계산이 맞으면 정상, 비용은 포인트 제외", () => {
  assert.equal(issue(split), undefined);
  const result = assessPayment(fields(split));
  assert.equal(result.sum, 11000);
  assert.equal(result.review, "");
  assert.equal(expense(split), 8000); // 11,000 − 포인트 2,000 − 부가세 1,000
  assert.match(assessPayment(fields({ ...split, cardPaid: "8900" })).review, /10,900원/);
  assert.equal(assessPayment(fields({ ...split, cardPaid: undefined })).review, "");
  assert.match(assessPayment(fields({ ...split, pointMode: undefined })).review, /할인/);
});
test("전액 포인트 결제에서만 승인번호 생략 가능", () => {
  const zero = { ...split, approvalNo: "", cardPaid: "0", pointsUsed: "11000" };
  assert.equal(issue(zero), undefined);
  assert.ok(issue({ ...zero, pointsUsed: "10999" }));
  assert.ok(issue({ ...zero, cardPaid: "" }));
});
test("보증금 별도 합산, 중복 계상·일반 합계 오류 차단", () => {
  const f = { ...d, total: "11100", deposit: "100" };
  assert.equal(issue(f), undefined);
  assert.ok(issue({ ...f, taxFree: "100" }));
  assert.ok(issue({ ...f, deposit: "-1" }));
  assert.ok(issue({ ...d, pointsUsed: "2147483648" }));
  assert.ok(paymentError({ cardPaid: -1 }));
  assert.equal(checkRules(fields(f)).find((c) => c.field === "rule:sum")?.status, "ok");
});
test("세액 기준이 다르거나 금액이 불명확하면 자동 수정 없이 확인 요청", () => {
  const f = { ...split, total: "9000" };
  assert.equal(issue(f), undefined);
  assert.match(assessPayment(fields(f)).review, /이미 뺀/);
  assert.ok(issue({ ...d, total: "9000" }));
  assert.equal(fields(f).vat, 1000);
  assert.equal(assessPayment({ total: 500, vat: 0 }).sum, null);
});
test("회원·카드 식별정보와 적립행을 통과시키지 않음", () => {
  const pass = (text: string) =>
    Object.keys(readLines([{ text, confidence: 96 }]).fields).some((k) => k !== "pointMode");
  for (const value of [
    "포인트 차감금액 0",
    "포인트 사용 -2,000원",
    "쿠폰 할인금액 500",
    "카드 승인금액 9,000원",
    "보증금 100원",
  ])
    assert.ok(pass(value), value);
  for (const value of [
    "포인트 적립 55",
    "잔여포인트 200",
    "카드소유자 테스트",
    "포인트 차감금액 0000-****-****-1111",
    "회원번호 123456789",
    "포인트사용 1,000P",
    "포인트 사용액 1234567890123456",
  ])
    assert.equal(pass(value), false, value);
});
test("모델 응답의 음수 할인은 양수로 읽고 P 단위, 잘못된 값은 추정하지 않음", () => {
  const fields = normalizeAi({
    fields: {
      pointsUsed: "−2,000원",
      pointMode: "split",
      couponDiscount: "-500",
      cardPaid: "9,000",
      deposit: 0,
    },
  }).fields;
  assert.deepEqual(paymentOf(fields), {
    pointsUsed: 2000,
    cardPaid: 9000,
    couponDiscount: 500,
    deposit: 0,
    pointMode: "split",
  });
  const other = normalizeAi({ fields: { pointsUsed: "200P", cardPaid: -1, couponDiscount: null } }).fields;
  assert.deepEqual(paymentOf(other), { pointMode: "review" });
});
test("모바일 AI 수신 → 검토 → 저장. 카드·적립 정보와 원시 응답 제외", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/ocr") return new Response(null, { status: 404 });
    if (url === "/api/analyze")
      return Response.json({
        fields: { ...split, pointsUsed: "-2,000원", couponDiscount: "0", cardHolder: "누구", earned: 77 },
        aiRaw: { unsafe: true },
      });
    const body = JSON.parse(String(init.body));
    assert.equal(body.pointsUsed, 2000);
    assert.equal(body.couponDiscount, 0);
    assert.equal(body.cardPaid, 9000);
    assert.equal(body.pointMode, "split");
    assert.equal(body.total, 11000);
    for (const key of ["cardHolder", "earned", "aiRaw"]) assert.ok(!(key in body));
    return Response.json({ id: "mock", fields: body });
  });
  const r = await recognize(image);
  assert.ok(r.uncertain.includes("pointsUsed"));
  await save({
    ...image,
    ...fields(r.draft),
    employeeId: "01",
    accountCode: "a",
    projectId: "p",
    companions: [],
  });
});
test("이전 서버가 추가 내역을 무시하면 저장 완료를 표시하지 않음", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ id: "mock", fields: {} }));
  await assert.rejects(
    save({ ...image, ...fields(split), employeeId: "01", accountCode: "a", projectId: "p", companions: [] }),
    /payment-not-saved/,
  );
});

test("불확실한 할인 판단과 미판독 사용액은 검토 대상으로 보관", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      fields: { ...d, pointsUsed: 1000, pointMode: "discount" },
      confidence: { pointsUsed: 0.4 },
    }),
  );
  assert.equal((await recognize(image)).draft.pointMode, "review");
  const missing = fields({ ...d, pointMode: "review" });
  assert.equal(missing.pointsUsed, undefined);
  assert.match(assessPayment(missing).review, /읽지 못/);
});
