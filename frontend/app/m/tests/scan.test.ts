import assert from "node:assert/strict";
import test from "node:test";
import { checked, requiredChecks } from "../confirm";
import { estimateTilt, enhance } from "../preprocess";
import { readLines, supportedTotal } from "../read-lines";
import { empty, fromAnalysis, save, fields } from "../receipt";

function lines(...values: string[]) {
  return values.map((text) => ({ text, confidence: 93 }));
}
test("글줄 기울기 부호와 회전 크기 추정, 빈 배경 유지", () => {
  const w = 480,
    h = 470;
  for (const degrees of [-15, -7, 0, 5.6, 12, 18]) {
    const bytes = new Uint8Array(w * h).fill(239);
    for (let row = 100; row < h - 90; row += 32)
      for (let x = 45; x < w - 45; x++)
        if (x % 15 < 10)
          for (let dy = 0; dy < 10; dy++)
            bytes[(row + dy + Math.round((x - w / 2) * Math.tan((degrees * Math.PI) / 180))) * w + x] = 20;
    assert.ok(Math.abs(estimateTilt(bytes, w, h) - degrees) < 0.5);
  }
  const empty = new Uint8Array(w * h).fill(250);
  assert.equal(estimateTilt(empty, w, h), 0);
  assert.ok(enhance(empty, w, new Uint8ClampedArray(w * h * 4)).blank);
});
test("대비 보정은 글자 양쪽의 명암 차이를 높이며 빈 이미지와 구분", () => {
  const gray = new Uint8Array(6400);
  for (let i = 0; i < gray.length; i++) gray[i] = i % 80 < 40 ? 95 : 179;
  const out = new Uint8ClampedArray(4 * gray.length);
  assert.equal(enhance(gray, 80, out).blank, false);
  assert.ok(out[4 * 121] - out[4 * 118] > 84);
});
test("전체 텍스트에서 영수증 값만 등록 폼으로 이동", () => {
  const a = readLines(
    lines(
      "상호명 예시상점",
      "사업자등록번호 123-45-67891",
      "결제일 2026-12-01",
      "승인번호 00123456",
      "카드번호 0000-0000-0000-0000",
      "카드소유자 가상인",
      "총 결제금액 11,000원",
      "과세 공급가액 10,000원",
      "면세 금액 0원",
      "부가세 1,000원",
      "포인트 결제 2,000원",
      "카드 결제 9,000원",
      "포인트 잔액 5,000원",
    ),
  );
  const result = fromAnalysis(a);
  assert.deepEqual(result.draft, {
    vendor: "예시상점",
    bizNo: "1234567891",
    paidAt: "2026-12-01",
    approvalNo: "00123456",
    total: "11000",
    taxableSupply: "10000",
    taxFree: "0",
    vat: "1000",
    cardPaid: "9000",
    pointsUsed: "2000",
    pointMode: "split",
  });
  assert.equal(supportedTotal(a), undefined);
  assert.equal(supportedTotal({ fields: { ...a.fields, total: 1000 } }), 11000);
  assert.equal(supportedTotal({ fields: { ...a.fields, total: 1000, cardPaid: 8000 } }), undefined);
  assert.equal(supportedTotal({ fields: { ...a.fields, total: 1000, vat: null } }), undefined);
});
test("여러 합계가 충돌하면 추측하지 않고 빈칸으로 보냄", () => {
  assert.equal(readLines(lines("총 결제금액 9000원", "합계 10000원")).fields.total, undefined);
  assert.throws(() => fromAnalysis({ fields: {}, ok: false }));
  assert.throws(() => fromAnalysis(readLines(lines("일반 안내문", "포인트 적립 900원"))));
});
test("확인은 값별로 일치해야 하며 빈칸, 수정, 초기화 시 해제", () => {
  const d = {
    ...empty,
    total: "9000",
    taxFree: "0",
    cardPaid: "9000",
    pointsUsed: "2000",
    pointMode: "split" as const,
  };
  assert.equal(requiredChecks(empty).length, 8);
  assert.equal(requiredChecks(d).length, 11);
  assert.equal(checked({}, d, "total"), false);
  assert.equal(checked({ total: "9000" }, d, "total"), true);
  assert.equal(checked({ total: "8000" }, d, "total"), false);
  assert.equal(checked({ taxFree: "0" }, d, "taxFree"), true);
  assert.equal(checked({ approvalNo: "" }, d, "approvalNo"), false);
});
test("직접 입력 등록에 사진 전송이나 AI 호출이 필요하지 않음", async (t) => {
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    assert.equal(path, "/api/receipts");
    const row = JSON.parse(String(init.body));
    assert.equal(row.entryMode, "manual");
    assert.ok(!("imagePath" in row));
    return Response.json({ id: "unit", fields: row });
  });
  await save({
    ...fields({
      vendor: "예시",
      paidAt: "2026-12-01",
      approvalNo: "0123456",
      bizNo: "1234567891",
      total: "5500",
      vat: "500",
      taxFree: "0",
      taxableSupply: "5000",
    }),
    entryMode: "manual",
    employeeId: "D",
    accountCode: "T",
    projectId: "P",
    companions: [],
  });
});

test("깨진 라벨 뒤의 날짜와 시각을 카드번호로 오인하지 않는다", () => {
  const a = readLines(lines("HUT: 2026-11-24 12:01:00", "카드번호 0000-0000-0000-0000"));
  assert.deepEqual(a.fields, { paidAt: "2026-11-24" });
});

test("주소 중 시·군만 남기고 다른 지역이 섞이면 직접 확인한다", () => {
  const a = readLines(lines("주소: 경기도 의정부시 가상로 100", "총 결제금액 1,000원"));
  const { draft } = fromAnalysis(a);
  assert.equal(draft.regionCity, "의정부시");
  assert.ok(requiredChecks(draft).includes("regionCity"));
  assert.equal(JSON.stringify(a).includes("가상로"), false);
  assert.equal(readLines(lines("주소 경기도 의정부시", "주소 경기도 성남시")).regionCity, null);
});
