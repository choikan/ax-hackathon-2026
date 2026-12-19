import test from "node:test";
import assert from "node:assert/strict";
import { toDbRow, toApiRow } from "./receipts";
import { buildChecks, fromAi, fromReceipt, fromVoucher } from "./verify";
import { POST } from "../app/api/export/route";
import * as XLSX from "xlsx";
const entry = {
  vendor: "테스트상점",
  bizNo: "1234567891",
  paidAt: "2026-12-01",
  total: 11000,
  taxableSupply: 10000,
  taxFree: 0,
  vat: 1000,
  cardPaid: 9000,
  pointsUsed: 2000,
  pointMode: "split" as const,
  couponDiscount: 0,
};
test("저장 → 재조회. 미확정 지출과 AI 판독값을 분리", async () => {
  const row = toDbRow(entry);
  assert.equal(row.verify_status, "warn");
  assert.equal(fromAi(row.ai_raw), null);
  assert.equal(row.ai_status, undefined);
  const view = await toApiRow({ ...row, expense_amount: 10000 });
  assert.equal(view.fields.pointsUsed, 2000);
  assert.equal(view.expenseAmount, null);
  const confirmed = await toApiRow({ ...row, expense_amount: 10000, verify_status: "confirmed" });
  assert.equal(confirmed.expenseAmount, 10000);
  const before = { ...row, ai_raw: { ...(row.ai_raw as object), fields: { vendor: "테스트" } } };
  const patch = toDbRow({ pointsUsed: 500, cardPaid: 10500 }, before);
  assert.equal(fromReceipt({ ...before, ...patch }).pointsUsed, 500);
  assert.equal(fromAi(patch.ai_raw)?.vendor, "테스트");
});
test("포인트와 일치하는 카드 전표 차이는 확인 필요, 무관한 차이는 불일치", () => {
  const me = fromReceipt(toDbRow(entry));
  const v = fromVoucher({
    ...toDbRow(entry),
    total: 9000,
    vat: 818,
    taxable_supply: 8182,
    raw: { expenseAmount: 8182 },
  });
  const check = buildChecks("test", me, null, v);
  assert.equal(check.overall, "warn");
  assert.ok(check.checks.some((c) => c.field === "pointsUsed" && c.receipt === 2000));
  assert.equal(buildChecks("test", me, null, { ...v, total: 8900 }).overall, "mismatch");
  assert.equal(buildChecks("test", me, null, { ...v, paidAt: "2026-12-05" }).overall, "mismatch");
});
test("내보낸 엑셀을 다시 열어 미확정 비용 공란과 포인트 확인", async () => {
  const row = await toApiRow({ ...toDbRow(entry), expense_amount: 10000 });
  const res = await POST(
    new Request("https://example.invalid/", { method: "POST", body: JSON.stringify({ rows: [row] }) }),
  );
  assert.equal(res.status, 200);
  const book = XLSX.read(await res.arrayBuffer(), { type: "array" });
  const [record] = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[book.SheetNames[0]]);
  assert.equal(record["포인트 사용액"], 2000);
  assert.equal(record["카드 승인금액"], 9000);
  assert.equal(record["비용처리 금액"], undefined);
  assert.equal(record["상태"], "확인 필요");
});
test("사진 없는 등록과 비공개 증빙의 URL은 조회 결과에 노출하지 않음", async () => {
  for (const image_path of ["manual/test", "private-receipts/2026-12/test.jpg"]) {
    const row = await toApiRow({ image_path, ai_raw: null });
    assert.equal(row.imageUrl, null);
  }
});
test("전체 이미지 분석은 승인 설정이 없으면 외부 호출 없이 중단", async (t) => {
  const { GET, POST } = await import("../app/api/analyze/route");
  const old = process.env.RECEIPT_FULL_SCAN_AI;
  try {
    delete process.env.RECEIPT_FULL_SCAN_AI;
    const network = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("no network");
    });
    assert.equal((await GET().json()).fullScan, false);
    const body = new FormData();
    body.append("file", new Blob(["test"], { type: "image/jpeg" }), "test.jpg");
    const response = await POST(new Request("https://example.invalid/", { method: "POST", body }));
    assert.equal(response.status, 403);
    assert.equal(network.mock.calls.length, 0);
  } finally {
    if (old === undefined) delete process.env.RECEIPT_FULL_SCAN_AI;
    else process.env.RECEIPT_FULL_SCAN_AI = old;
  }
});
