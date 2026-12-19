import { sensitive } from "./privacy";
import { assessPayment, extraKeys, extraLabels, isMode, paymentOf, type PointMode } from "../../lib/domestic";
export const labels = {
  vendor: "거래처",
  bizNo: "사업자등록번호",
  paidAt: "결제일자",
  approvalNo: "승인번호",
  total: "총 결제금액",
  taxableSupply: "과세 공급가액",
  taxFree: "면세·부가세 제외 금액",
  vat: "부가세",
  ...extraLabels,
};
export type Key = keyof typeof labels;
export const keys = Object.keys(labels) as Key[];
export const basicKeys = keys.filter((k) => !(k in extraLabels));
export type Draft = Record<Exclude<Key, keyof typeof extraLabels>, string> &
  Partial<Record<keyof typeof extraLabels, string>> & { pointMode?: PointMode; regionCity?: string };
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
export const money = new Set<Key>(["total", "taxableSupply", "taxFree", "vat", ...extraKeys]);
export function won(n: number) {
  return n.toLocaleString("ko-KR") + "원";
}
export function expense(d: Draft) {
  if (!d.total || !d.vat || Number(d.total) < Number(d.vat)) return null;
  return Number(d.total) - Number(d.vat);
}
export function fields(d: Draft) {
  return {
    vendor: d.vendor,
    bizNo: d.bizNo,
    paidAt: d.paidAt,
    approvalNo: d.approvalNo,
    ...paymentOf({
      ...Object.fromEntries(extraKeys.filter((k) => d[k]?.trim()).map((k) => [k, Number(d[k])])),
      pointMode: d.pointMode,
    }),
    total: Number(d.total),
    vat: Number(d.vat),
    taxFree: Number(d.taxFree),
    taxableSupply: Number(d.taxableSupply),
  };
}
// 인식 원본에는 폼에 허용된 값만 담는다. 빈칸을 0원으로 기록하지 않는다.
export function aiFields(d: Draft) {
  const out: Partial<Record<Key, string | number>> = {};
  for (const k of keys) {
    const value = d[k]?.trim();
    if (value && !sensitive(value)) out[k] = money.has(k) ? Number(value) : value;
  }
  return out;
}

export function mobileReview(original: Draft | undefined, final: Draft, by: string) {
  if (!original) return undefined;
  const values = aiFields(original);
  if (!Object.keys(values).length) return undefined;
  return {
    source: "mobile",
    fields: values,
    review: {
      by,
      at: new Date().toISOString(),
      confirmed: keys.filter((k) => k in values && original[k] === final[k]),
      edited: keys.filter((k) => k in values && original[k] !== final[k]),
      manual: keys.filter((k) => !(k in values) && final[k]?.trim()),
    },
  };
}
export function pointsOnly(d: Draft) {
  return (
    d.pointMode === "split" &&
    d.cardPaid === "0" &&
    Number(d.total) > 0 &&
    Number(d.total) === Number(d.pointsUsed)
  );
}
export function issue(d: Draft) {
  if (sensitive(d.vendor) || sensitive(d.approvalNo)) return "카드 정보가 포함된 항목은 등록할 수 없어요.";
  for (const key of keys) {
    const value = d[key]?.trim();
    if (!value && (key in extraLabels || (key === "approvalNo" && pointsOnly(d)))) continue;
    if (!value) return labels[key] + " 항목을 입력해 주세요.";
    if (money.has(key) && (!/^\d+$/.test(value) || Number(value) > 2147483647))
      return labels[key] + "을 확인해 주세요.";
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(d.paidAt) ||
    !Number.isFinite(Date.parse(d.paidAt)) ||
    new Date(d.paidAt).toISOString().slice(0, 10) !== d.paidAt
  )
    return "결제일자를 확인해 주세요.";
  if (!/^\d{10}$/.test(d.bizNo)) return "사업자등록번호 10자리를 입력해 주세요.";
  if (d.approvalNo && !/^[a-zA-Z0-9-]{1,12}$/.test(d.approvalNo))
    return "카드번호 대신 승인번호를 입력해 주세요.";
  const f = fields(d);
  if (!f.total) return "영수증 합계를 확인해 주세요.";
  return assessPayment(f).error;
}
export type Option = { id: string; name: string; dept?: string; parent?: string; mock?: boolean };
export function employeeLabel(person: Option) {
  const name = person.mock ? "[임시] " + person.name : person.name.slice(0, 1) + "**";
  const id = person.mock ? person.id : "•••" + (person.id.length > 3 && !person.id.includes(":") ? person.id.slice(-3) : "");
  return name + (person.dept ? " · " + person.dept : "") + " (" + id + ")";
}
export type Guest = { employeeId: string; employeeName: string } | { externalName: string };
export type Upload = { imagePath: string; imageHash: string };
export type Proof = Upload | { entryMode: "manual"; imagePath?: never; imageHash?: never };
export type RecordInput = Proof &
  ReturnType<typeof fields> & {
    employeeId: string;
    accountCode: string;
    subAccountCode?: string;
    projectId: string;
    companions: Guest[];
    regionCity?: string;
    aiRaw?: ReturnType<typeof mobileReview>;
  };

// API 계약 변경 시 이 파일만 수정한다. 인증 키는 서버에서 관리한다.
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), path === "analyze" || path === "ocr" ? 125000 : 45000);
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
  const mode = await request<{mode: "private" | "demo"}>("mode");
  let init: RequestInit;
  if (mode.mode === "demo") {
    // HTTPS 공개 환경에서 원본은 기기 밖으로 전혀 전송하지 않는다.
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    init = json({hash});
  } else if (mode.mode === "private") {
    const body = new FormData();
    body.append("file", file, "receipt.jpg");
    init = {method: "POST", body};
  } else throw new Error("environment");
  const data = await request<Partial<Upload> & { path?: string; hash?: string; duplicate?: boolean }>(
    "upload",
    init,
  );
  if (data.duplicate) throw new Error("409");
  const imagePath = data.imagePath || data.path,
    imageHash = data.imageHash || data.hash;
  if (!imagePath || !imageHash) throw new Error("upload");
  return { imagePath, imageHash };
}
export type Analysis = {
  ok?: boolean;
  regionCity?: string | null;
  fields: Partial<Record<Key | "pointMode", string | number | null>>;
  confidence?: Partial<Record<Key, number>>;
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
  return fromAnalysis(result);
}
export function fromAnalysis(result: Analysis) {
  if (result.ok === false || !result.fields) throw new Error("empty");
  const draft = { ...empty },
    uncertain: Key[] = [];
  for (const key of keys) {
    const raw = result.fields[key];
    if (typeof raw !== "string" && typeof raw !== "number") continue;
    let value = String(raw).trim();
    if (key !== "paidAt" && sensitive(value)) continue;
    if (key === "vendor" && value.length > 100) continue;
    if (money.has(key)) {
      value = value.normalize("NFKC").replace(/[원₩\s]/g, "");
      if (key === "pointsUsed" || key === "couponDiscount") value = value.replace(/^[-−]/, "");
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value)) continue;
      value = value.replace(/,/g, "");
      if (!/^\d{1,10}$/.test(value) || Number(value) > 2147483647) continue;
    }
    if (key === "bizNo") value = value.replace(/[-\s]/g, "");
    if (key === "bizNo" && !/^\d{10}$/.test(value)) continue;
    if (key === "approvalNo" && !/^[a-zA-Z0-9-]{1,12}$/.test(value)) continue;
    if (key === "paidAt" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) continue;
    draft[key] = value;
    if ((result.confidence?.[key] ?? 0) < 0.6) uncertain.push(key);
  }
  if (Number(draft.pointsUsed) > 0) {
    const mode = result.fields.pointMode;
    draft.pointMode =
      isMode(mode) && !(mode === "discount" && uncertain.includes("pointsUsed")) ? mode : "review";
  } else if (!draft.pointsUsed && (isMode(result.fields.pointMode) || result.fields.pointsUsed != null)) {
    draft.pointMode = "review";
    uncertain.push("pointsUsed");
  }
  if (!Object.values(draft).some(Boolean)) throw new Error("empty");
  const region = typeof result.regionCity === "string" && !sensitive(result.regionCity)
    ? result.regionCity.trim().slice(0, 20) : "";
  if (region) draft.regionCity = region;
  return { draft, uncertain, region };
}
export async function save(input: RecordInput) {
  if (
    issue({
      vendor: input.vendor,
      bizNo: input.bizNo,
      paidAt: input.paidAt,
      approvalNo: input.approvalNo,
      ...Object.fromEntries(extraKeys.filter((k) => input[k] != null).map((k) => [k, String(input[k])])),
      pointMode: input.pointMode,
      total: String(input.total),
      vat: String(input.vat),
      taxableSupply: String(input.taxableSupply),
      taxFree: String(input.taxFree),
    }) ||
    sensitive(input.regionCity ?? "") ||
    input.companions.some((g) => "externalName" in g && sensitive(g.externalName))
  )
    throw new Error("privacy");
  const payment = paymentOf(input);
  const result = await request<{ id?: string | number; receiptId?: string | number; fields?: unknown }>(
    "receipts",
    json(input),
  );
  if (!result.id && !result.receiptId) throw new Error("no-id");
  const saved = paymentOf(result.fields);
  if (Object.keys(payment).some((k) => saved[k as keyof typeof saved] !== payment[k as keyof typeof payment]))
    throw new Error("payment-not-saved");
  return String(result.id ?? result.receiptId);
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
