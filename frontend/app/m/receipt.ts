import { sensitive } from "./privacy";
export const labels = {
  vendor: "거래처",
  bizNo: "사업자등록번호",
  paidAt: "결제일자",
  approvalNo: "승인번호",
  total: "총 결제금액",
  taxableSupply: "과세 공급가액",
  taxFree: "면세·부가세 제외 금액",
  vat: "부가세",
};
export type Key = keyof typeof labels;
export const keys = Object.keys(labels) as Key[];
export type Draft = Record<Key, string>;
export const empty: Draft = {
  vendor: "",
  bizNo: "",
  paidAt: "",
  approvalNo: "",
  total: "",
  taxableSupply: "",
  taxFree: "",
  vat: "",
};
export const money = new Set<Key>(["total", "taxableSupply", "taxFree", "vat"]);
export function won(n: number) {
  return n.toLocaleString("ko-KR") + "원";
}
export function expense(d: Draft) {
  return d.total && d.vat ? Number(d.total) - Number(d.vat) : null;
}
export function fields(d: Draft) {
  return {
    ...d,
    total: Number(d.total),
    vat: Number(d.vat),
    taxFree: Number(d.taxFree),
    taxableSupply: Number(d.taxableSupply),
  };
}
/** AI가 채운 칸만 서버 형식으로. 금액은 숫자, 빈칸은 뺀다 */
export function aiFields(d: Draft) {
  const out: Record<string, string | number> = {};
  for (const k of keys) if (d[k] !== "") out[k] = money.has(k) ? Number(d[k]) : d[k];
  return out;
}
export function issue(d: Draft) {
  if (sensitive(d.vendor) || sensitive(d.approvalNo))
    return "카드 정보가 포함된 항목은 등록할 수 없어요.";
  for (const key of keys) {
    if (!d[key].trim()) return labels[key] + " 항목을 입력해 주세요.";
    if (money.has(key) && (!/^\d+$/.test(d[key]) || Number(d[key]) > 2147483647))
      return labels[key] + "을 확인해 주세요.";
  }
  if (!/^\d{10}$/.test(d.bizNo)) return "사업자등록번호 10자리를 입력해 주세요.";
  if (!/^[a-zA-Z0-9-]{1,12}$/.test(d.approvalNo)) return "카드번호 대신 승인번호를 입력해 주세요.";
  const f = fields(d);
  if (!f.total || f.total !== f.taxableSupply + f.taxFree + f.vat)
    return "총액과 세부 금액 합계가 달라요. 봉투값 등은 면세·부가세 제외 금액에 포함해 주세요.";
}
export type Option = { id: string; name: string; dept?: string; parent?: string; mock?: boolean };
export type Guest = { employeeId: string; employeeName: string } | { externalName: string };
export type Upload = { imagePath: string; imageHash: string };
export type RecordInput = Upload &
  ReturnType<typeof fields> & {
    employeeId: string;
    accountCode: string;
    subAccountCode?: string;
    projectId: string;
    companions: Guest[];
    regionCity?: string; // AI가 영수증 주소에서 뽑은 시 단위 지역
    aiRaw?: unknown; // AI 원래 값 + 사원 확인 기록 (관리자 비교 화면의 'AI 판독' 칸)
  };

// API 계약 변경 시 이 파일만 수정한다. 인증 키는 서버에서 관리한다.
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    path === "analyze" || path === "ocr" ? 125000 : 45000,
  );
  try {
    const res = await fetch("/api/" + path, { ...init, cache: "no-store", signal: controller.signal });
    if (!res.ok) throw new Error(String(res.status));
    const body = await res.json();
    if (!body || (body.error && !body.mock) || body.success === false) throw new Error("response");
    return body;
  } finally {
    clearTimeout(timer);
  }
}
function json(input: unknown) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  };
}
export async function upload(file: Blob): Promise<Upload> {
  const body = new FormData();
  body.append("file", file, "receipt.jpg");
  const data = await request<Partial<Upload> & { path?: string; hash?: string; duplicate?: boolean }>(
    "upload",
    {
      method: "POST",
      body,
    },
  );
  if (data.duplicate) throw new Error("409");
  const imagePath = data.imagePath || data.path,
    imageHash = data.imageHash || data.hash;
  if (!imagePath || !imageHash) throw new Error("upload");
  return { imagePath, imageHash };
}
type Analysis = {
  fields: Partial<Record<Key, string | number | null>>;
  confidence?: Partial<Record<Key, number>>;
  regionCity?: string | null;
};
export async function recognize(image: Upload) {
  let result: Analysis;
  try {
    result = await request<Analysis>("ocr", json(image));
  } catch (error) {
    // 초기 명세의 /analyze 경로도 지원한다. 시간 초과 시 중복 호출하지 않는다.
    if (!(error instanceof Error) || error.message !== "404") throw error;
    result = await request<Analysis>("analyze", json(image));
  }
  const draft = { ...empty },
    uncertain: Key[] = [];
  for (const key of keys) {
    const raw = result.fields[key];
    if (typeof raw !== "string" && typeof raw !== "number") continue;
    let value = String(raw).trim();
    if (key !== "paidAt" && sensitive(value)) continue;
    if (key === "vendor" && value.length > 100) continue;
    if (money.has(key)) {
      value = value.replace(/[,원\s]/g, "");
      if (!/^\d{1,10}$/.test(value) || Number(value) > 2147483647) continue;
    }
    if (key === "bizNo") value = value.replace(/[-\s]/g, "");
    if (key === "bizNo" && !/^\d{10}$/.test(value)) continue;
    if (key === "approvalNo" && !/^[a-zA-Z0-9-]{1,12}$/.test(value)) continue;
    if (key === "paidAt" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) continue;
    draft[key] = value;
    if ((result.confidence?.[key] ?? 0) < 0.6) uncertain.push(key);
  }
  if (!Object.values(draft).some(Boolean)) throw new Error("empty");
  const regionCity = typeof result.regionCity === "string" && result.regionCity.length <= 20 ? result.regionCity : undefined;
  return { draft, uncertain, regionCity };
}
export async function save(input: RecordInput) {
  if (
    issue({
      ...input,
      total: String(input.total),
      vat: String(input.vat),
      taxableSupply: String(input.taxableSupply),
      taxFree: String(input.taxFree),
    }) ||
    input.companions.some((g) => "externalName" in g && sensitive(g.externalName))
  )
    throw new Error("privacy");
  const result = await request<{ id?: string | number; receiptId?: string | number }>(
    "receipts",
    json(input),
  );
  if (!result.id && !result.receiptId) throw new Error("no-id");
}
type Account = { code: string; name: string; children: { code: string; name: string }[] };
type Row = { employeeId?: string; projectId?: string; name: string; dept?: string };
export async function lookup(kind: "accounts" | "projects" | "employees", q = ""): Promise<Option[]> {
  if (kind === "accounts") {
    const accounts = await request<Account[]>("accounts");
    return accounts.flatMap((a) => [
      { id: a.code, name: a.name },
      ...a.children.map((c) => ({ id: c.code, name: c.name, parent: a.code })),
    ]);
  }
  if (sensitive(q)) return [];
  const data = await request<{ items: Row[]; mock: boolean }>(
    "lookup/" + kind + (q ? "?q=" + encodeURIComponent(q) : ""),
  );
  return data.items
    .map((row) => ({
      id: String((kind === "employees" ? row.employeeId : row.projectId) ?? ""),
      name: row.name,
      dept: row.dept,
      mock: data.mock,
    }))
    .filter((o) => o.id && o.name);
}
