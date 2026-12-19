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
test("저장 → 재조회. 포인트가 맞게 반영된 건은 정상 흐름, 비용은 포인트 제외", async () => {
  const row = toDbRow(entry);
  assert.equal(row.verify_status, undefined); // 계산이 맞으면 '확인 필요'로 강제하지 않는다
  assert.equal(fromAi(row.ai_raw), null);
  assert.equal(row.ai_status, undefined);
  const view = await toApiRow({ ...row, expense_amount: 10000 });
  assert.equal(view.fields.pointsUsed, 2000);
  assert.equal(view.expenseAmount, 8000); // DB 계산 컬럼(총액−부가세)이 아니라 포인트 기준
  const unsure = toDbRow({ ...entry, pointMode: "review" });
  assert.equal(unsure.verify_status, "warn");
  assert.equal((await toApiRow({ ...unsure, expense_amount: 10000 })).expenseAmount, null);
  const before = { ...row, ai_raw: { ...(row.ai_raw as object), fields: { vendor: "테스트" } } };
  const patch = toDbRow({ pointsUsed: 500, cardPaid: 10500 }, before);
  assert.equal(fromReceipt({ ...before, ...patch }).pointsUsed, 500);
  assert.equal(fromAi(patch.ai_raw)?.vendor, "테스트");
});
test("ERP는 포인트 제외 금액과 비교. 포인트 미반영·세액 재계산은 불일치", () => {
  const me = fromReceipt(toDbRow(entry));
  const v = fromVoucher({ ...toDbRow(entry), total: 9000, vat: 1000, taxable_supply: 10000, raw: { expenseAmount: 8000 } });
  const check = buildChecks("test", me, null, v);
  assert.deepEqual(check.checks.filter((c) => c.status !== "ok").map((c) => c.label), []);
  assert.ok(check.checks.some((c) => c.field === "pointsUsed" && c.receipt === 2000));
  assert.equal(buildChecks("test", me, null, { ...v, total: 8900 }).overall, "mismatch");
  assert.equal(buildChecks("test", me, null, { ...v, paidAt: "2026-12-05" }).overall, "mismatch");
  assert.equal(buildChecks("test", me, null, { ...v, vat: 818, taxableSupply: 8182 }).overall, "mismatch");
});
test("내보낸 엑셀: 승인·합계금액과 월말 합계는 포인트 제외, 비용처리 금액은 포인트 기준", async () => {
  const row = await toApiRow({ ...toDbRow(entry), expense_amount: 10000, verify_status: "match" });
  const res = await POST(
    new Request("https://example.invalid/", { method: "POST", body: JSON.stringify({ rows: [row] }) }),
  );
  assert.equal(res.status, 200);
  const book = XLSX.read(await res.arrayBuffer(), { type: "array" });
  assert.deepEqual(book.SheetNames, ["입력목록", "월말 합계", "결제 상세"]);
  const [header] = XLSX.utils.sheet_to_json<string[]>(book.Sheets["입력목록"], { header: 1 });
  assert.equal(header.length, 26);
  const [input] = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["입력목록"]);
  assert.equal(input["승인금액"], 9000);
  assert.equal(input["합계금액"], 9000);
  assert.equal(input["부가세"], 1000);
  const totals = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["월말 합계"]);
  assert.equal(totals.length, 2);
  assert.ok(totals.every((r) => r["총결제금액"] === 9000 && r["비용처리금액"] === 8000));
  const [record] = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["결제 상세"]);
  assert.equal(record["포인트 사용액"], 2000);
  assert.equal(record["포인트 차감 전 구매금액"], 11000);
  assert.equal(record["비용 인정 결제금액"], 9000);
  assert.equal(record["카드 승인금액"], 9000);
  assert.equal(record["비용처리 금액"], 8000);
  assert.equal(record["상태"], "정상");
});
test("포인트 구분이 불확실한 건은 엑셀에서 비용처리 금액 공란, 확인 필요", async () => {
  const unsure = toDbRow({ ...entry, pointMode: "review" });
  const row = await toApiRow({ ...unsure, expense_amount: 10000 });
  const res = await POST(new Request("https://example.invalid/", { method: "POST", body: JSON.stringify({ rows: [row] }) }));
  const book = XLSX.read(await res.arrayBuffer(), { type: "array" });
  const [record] = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["결제 상세"]);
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

test("모바일 판독 원래 값·사원 확인 기록·복합결제 저장 및 관리자 비교", async () => {
  const { mobileReview, fromAnalysis, fields } = await import("../app/m/receipt");
  const original = fromAnalysis({ fields: { ...entry, vendor: "예시", total: 11200, vat: null } }).draft;
  const final = { ...original, total: "11000", vat: "1000" };
  const aiRaw = mobileReview(original, final, "demo-employee");
  assert.ok(aiRaw);
  assert.equal(aiRaw.fields.taxFree, 0);
  assert.equal(aiRaw.fields.vat, undefined);
  assert.equal(aiRaw.fields.approvalNo, undefined);
  assert.deepEqual(aiRaw.review.edited, ["total"]);
  assert.deepEqual(aiRaw.review.manual, ["vat"]);
  assert.ok(aiRaw.review.confirmed.includes("pointsUsed"));
  assert.ok(!aiRaw.review.confirmed.includes("deposit"));
  const row = toDbRow({ ...fields(final), aiRaw });
  assert.equal(fromReceipt(row).total, 11000);
  assert.equal(fromReceipt(row).pointsUsed, 2000);
  assert.equal(fromAi(row.ai_raw)?.total, 11200);
  assert.equal(row.ai_status, "done");
  assert.notEqual(row.verify_status, "warn"); // 포인트 계산이 맞는 복합결제는 확인 필요로 강제하지 않음
  assert.equal(mobileReview(undefined, final, "demo-employee"), undefined);
});

test("ERP 조직도 복합 ID와 프로젝트를 모바일에서 조회하고 표시 이름을 보호", async (t) => {
  const { employeeLabel, lookup } = await import("../app/m/receipt");
  const employees = await import("../app/api/lookup/employees/route");
  const projects = await import("../app/api/lookup/projects/route");
  const { ERP_API_URL, ERP_API_KEY } = process.env;
  process.env.ERP_API_URL = "https://erp.invalid/";
  process.env.ERP_API_KEY = "test-only";
  try {
    t.mock.method(globalThis, "fetch", async (url: string | URL) => {
      const u = new URL(url, "https://app.invalid");
      if (u.pathname === "/api/lookup/employees") return employees.GET(new Request(u));
      if (u.pathname === "/api/lookup/projects") return projects.GET(new Request(u));
      if (u.pathname === "/org-chart")
        return Response.json([{ DeptSeq: 81, DeptName: "가상팀", employees: [{ EmpName: "가상인" }] }]);
      if (u.pathname === "/projects/search") return Response.json([{ PJTNo: "QA", PJTName: "시연" }]);
      throw Error("unexpected request");
    });
    const [person] = await lookup("employees", "가상");
    assert.match(person.id, /^81:가\*\*-[0-9a-f]{8}$/);
    assert.equal(person.mock, false);
    assert.doesNotMatch(employeeLabel(person), /가상인/);
    assert.equal((await lookup("projects", "시연"))[0].id, "QA");
  } finally {
    if (ERP_API_URL === undefined) delete process.env.ERP_API_URL;
    else process.env.ERP_API_URL = ERP_API_URL;
    if (ERP_API_KEY === undefined) delete process.env.ERP_API_KEY;
    else process.env.ERP_API_KEY = ERP_API_KEY;
  }
});
