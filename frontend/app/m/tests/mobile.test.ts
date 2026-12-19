import assert from "node:assert/strict";
import test from "node:test";
import { sensitive } from "../privacy";
import { expense, fields, issue, lookup, recognize, save, upload, type Draft } from "../receipt";

const draft: Draft = {
  vendor: "테스트상점",
  bizNo: "0000000000",
  approvalNo: "00123456",
  paidAt: "2026-11-24",
  total: "8200",
  taxableSupply: "7364",
  taxFree: "100",
  vat: "736",
};
const ref = { imagePath: "example.jpg", imageHash: "samplehash" };
function response(obj: unknown) {
  return new Response(JSON.stringify(obj));
}
test("전체·부분 카드번호와 소유자 표시는 차단하고 승인번호는 유지", () => {
  for (const text of [
    "0000 1111 2222 3333",
    "0000-****-****-0000",
    "카드 소유자 가상고객",
    "Card holder Test",
    "카드번호",
    "명의자",
    "００００１１１１２２２２３３３３",
  ]) {
    assert.equal(sensitive(text), true);
  }
  for (const text of ["승인번호 00123456", "사업자등록번호 000-00-00000", "2026-11-24 12:01:00"])
    assert.equal(sensitive(text), false);
});
test("비용과 과세 공급가액, 판독 불가와 0원은 구분", () => {
  assert.equal(issue(draft), undefined);
  assert.equal(expense(draft), 7464);
  assert.equal(fields(draft).taxableSupply, 7364);
  assert.equal(expense({ ...draft, vat: "" }), null);
  assert.equal(expense({ ...draft, vat: "0" }), 8200);
  assert.ok(issue({ ...draft, approvalNo: "0000000000000000" }));
});
test("중복 사진은 OCR 전에 중단", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => url.endsWith("/mode") ? response({ mode: "private" }) : response({ duplicate: true, path: "x", hash: "x" }));
  await assert.rejects(upload(new Blob(["test"])), /409/);
});
test("OCR 결과에 섞인 카드 정보와 허용하지 않은 필드를 무시", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    response({
      fields: {
        ...draft,
        cardNumber: "test",
        vendor: "0000-1111-2222-3333",
        vat: null,
        cardHolder: "test",
      },
    }),
  );
  const result = await recognize(ref);
  assert.equal(result.draft.vendor, "");
  assert.equal(result.draft.vat, "");
  assert.equal(result.draft.approvalNo, "00123456");
  assert.ok(!("cardNumber" in result.draft) && !("cardHolder" in result.draft));
});
test("지역은 판독값을 받아 저장 본문에 넣고, 없으면 빈칸", async (t) => {
  let sent: Record<string, unknown> = {};
  const mock = t.mock.method(globalThis, "fetch", async () => response({ fields: draft, regionCity: "청주시" }));
  const { region } = await recognize(ref);
  assert.equal(region, "청주시");
  mock.mock.mockImplementation(async (_url: unknown, init?: RequestInit) => {
    sent = JSON.parse(String(init?.body));
    return response({ id: "test" });
  });
  await save({
    ...ref,
    ...fields(draft),
    employeeId: "001",
    projectId: "P",
    accountCode: "A",
    companions: [],
    regionCity: region,
  });
  assert.equal(sent.regionCity, "청주시");
  mock.mock.mockImplementation(async () => response({ fields: draft, regionCity: null }));
  assert.equal((await recognize(ref)).region, "");
});
test("팀 계정과목·사원·프로젝트 구조와 저장 본문", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/accounts")
      return response([{ code: "A", name: "비용", children: [{ code: "B", name: "식비" }] }]);
    if (url === "/api/lookup/employees")
      return response({ mock: true, items: [{ employeeId: "001", name: "가상사원" }] });
    if (url === "/api/lookup/projects")
      return response({ mock: true, items: [{ projectId: "P", name: "시연" }] });
    assert.equal(url, "/api/receipts");
    const body = JSON.parse(String(init.body));
    assert.equal(body.total, 8200);
    assert.equal(body.taxableSupply, 7364);
    assert.equal(body.approvalNo, "00123456");
    assert.ok(!("fields" in body || "aiRaw" in body));
    return response({ id: "test" });
  });
  assert.equal((await lookup("accounts"))[1].parent, "A");
  assert.equal((await lookup("employees"))[0].id, "001");
  assert.equal((await lookup("projects"))[0].id, "P");
  await save({
    ...ref,
    ...fields(draft),
    employeeId: "001",
    projectId: "P",
    accountCode: "A",
    subAccountCode: "B",
    companions: [],
  });
});

test("공개 체험의 사진은 기기 해시만 전송", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    if (url.endsWith("/mode")) return response({mode: "demo"});
    assert.equal(typeof init?.body, "string");
    const body = JSON.parse(String(init?.body));
    assert.match(body.hash, /^[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(body), ["hash"]);
    return response({ path: "demo/test.jpg", hash: body.hash });
  });
  await upload(new Blob(["synthetic"]));
  assert.equal(mock.mock.calls.length, 2);
});
