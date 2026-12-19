import test from "node:test";
import assert from "node:assert/strict";
import { toDbRow, toApiRow } from "./receipts";
import { buildChecks, fromAi, fromReceipt, fromVoucher } from "./verify";
import { POST } from "../app/api/export/route";
import * as XLSX from "xlsx";
process.env.AX_DATA_MODE = "demo";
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
  assert.deepEqual(book.SheetNames, ["입력목록", "월말 합계", "결제 상세"]);
  const [header] = XLSX.utils.sheet_to_json<string[]>(book.Sheets["입력목록"], { header: 1 });
  assert.equal(header.length, 26);
  const totals = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["월말 합계"]);
  assert.equal(totals.length, 2);
  assert.ok(totals.every((r) => r["총결제금액"] === 11000 && r["비용처리금액"] === 0));
  const [record] = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["결제 상세"]);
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
    assert.equal((await (await GET(new Request("https://example.invalid/api/analyze"))).json()).fullScan, false);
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
  assert.equal(row.verify_status, "warn");
  assert.equal(mobileReview(undefined, final, "demo-employee"), undefined);
});

test("ERP 조직도 복합 ID와 프로젝트를 모바일에서 조회하고 표시 이름을 보호", async (t) => {
  const { employeeLabel, lookup } = await import("../app/m/receipt");
  const employees = await import("../app/api/lookup/employees/route");
  const projects = await import("../app/api/lookup/projects/route");
  const { ERP_API_URL, ERP_API_KEY, AX_DATA_MODE, AX_PRIVATE_USERS_JSON } = process.env;
  const password = "test-only-not-production-123456";
  process.env.AX_DATA_MODE = "private";
  process.env.AX_PRIVATE_USERS_JSON = JSON.stringify([{ username:"admin", password, role:"admin" }]);
  const headers = { authorization: "Basic " + btoa("admin:" + password) };
  process.env.ERP_API_URL = "https://erp.invalid/";
  process.env.ERP_API_KEY = "test-only";
  try {
    t.mock.method(globalThis, "fetch", async (url: string | URL) => {
      const u = new URL(url, "https://app.invalid");
      if (u.pathname === "/api/lookup/employees") return employees.GET(new Request(u, {headers}));
      if (u.pathname === "/api/lookup/projects") return projects.GET(new Request(u, {headers}));
      if (u.pathname === "/org-chart")
        return Response.json([{ DeptSeq: 81, DeptName: "가상팀", employees: [{ EmpName: "가상인" }] }]);
      if (u.pathname === "/projects/search") return Response.json([{ PJTNo: "QA", PJTName: "시연" }]);
      throw Error("unexpected request");
    });
    const [person] = await lookup("employees", "가상");
    assert.match(person.id, /^81:가\*\*-[a-f0-9]{8}$/);
    assert.equal(person.mock, false);
    assert.doesNotMatch(employeeLabel(person), /가상인/);
    assert.equal((await lookup("projects", "시연"))[0].id, "QA");
  } finally {
    if (AX_DATA_MODE === undefined) delete process.env.AX_DATA_MODE; else process.env.AX_DATA_MODE = AX_DATA_MODE;
    if (AX_PRIVATE_USERS_JSON === undefined) delete process.env.AX_PRIVATE_USERS_JSON; else process.env.AX_PRIVATE_USERS_JSON = AX_PRIVATE_USERS_JSON;
    if (ERP_API_URL === undefined) delete process.env.ERP_API_URL;
    else process.env.ERP_API_URL = ERP_API_URL;
    if (ERP_API_KEY === undefined) delete process.env.ERP_API_KEY;
    else process.env.ERP_API_KEY = ERP_API_KEY;
  }
});
