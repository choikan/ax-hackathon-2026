import { regionOf } from "../../lib/region";
import { sensitive } from "./privacy";
import type { Key, Analysis } from "./receipt";

// 전체 사진 판독 후, 폼에 들어갈 값만 선택한다. 원문·이름·번호 목록을 남기지 않는다.
const amountLabels: [Key, RegExp][] = [
  ["pointsUsed", /^(포인트(사용|차감|할인|결제)|사용포인트|차감포인트|마일리지사용)(금액|금|액)?$/],
  ["couponDiscount", /^쿠폰(사용|차감|할인)(금액|금|액)?$/],
  ["deposit", /^보증금(액)?$/],
  ["taxFree", /^(비과세|면세|면세품|면세물품|면세상품|부가세제외)(금액|액|가액|합계)?$/],
  ["taxableSupply", /^(과세(물품|상품|대상)?(공급)?|공급)(금액|가액|액|가격)?$/],
  ["vat", /^(부가가치세|부가세|세액|VAT)(금액|액)?$/],
  ["cardPaid", /^(카드|신용카드|체크카드|카드승인|승인|신용승인|카드결제|신용카드결제)(금액|액|합계)?$/],
  [
    "total",
    /^(총결제|총합계|최종결제|결제합계|영수증합계|결제|합계|총액|받을|판매합계|실결제|TOTAL)(금액|액|금|합계)?$/,
  ],
];
export function readLines(lines: { text: string; confidence: number }[]): Analysis {
  const fields: Analysis["fields"] = {},
    confidence: NonNullable<Analysis["confidence"]> = {};
  const conflict = new Set<Key>();
  const regions = new Set<string>();
  let mode: "review" | "split" | "discount" | undefined;
  function set(k: Key, v: string | number, score: number) {
    if (conflict.has(k)) return;
    if (fields[k] != null && fields[k] !== v) {
      delete fields[k];
      delete confidence[k];
      conflict.add(k);
      return;
    }
    fields[k] = v;
    confidence[k] = Math.max(0, Math.min(1, score / 100));
  }
  for (const line of lines) {
    const text = line.text.normalize("NFKC").trim();
    if (sensitive(text)) continue;
    if (/^(?:가맹점주소|사업장주소|주소|소재지|[가-힣]{2,6}(?:시|도|군)\s)/.test(text)) {
      const city = regionOf(text.replace(/^(?:가맹점주소|사업장주소|주소|소재지)\s*[:：]?\s*/, ""));
      if (city) regions.add(city);
    }
    const t = text.toUpperCase().replace(/\s/g, "");
    let m = t.match(
      /^(?:사업자(?:등록)?(?:번호)?|등록번호|사업자NO)[:#]?([0-9]{3})-?([0-9]{2})-?([0-9]{5})$/,
    );
    if (m) {
      set("bizNo", m[1] + m[2] + m[3], line.confidence);
      continue;
    }
    m = t.match(/^(?:카드)?승인(?:번호|NO|코드)[:#]?([A-Z0-9]{4,11})$/);
    if (m) {
      set("approvalNo", m[1], line.confidence);
      continue;
    }
    m = t.match(
      /^(?:(?:결제|거래|승인|판매|발행|구입|주문)(?:일시|일자|일)|날짜|DATE|[^\d]{1,6}(?=[:]?\d{2,4}[-./]\d{1,2}[-./]\d{1,2}\d{1,2}:))?[:]?((?:20)?\d{2})[-./년](\d{1,2})[-./월](\d{1,2})(?:일|$|\D|\d{1,2}:)/,
    );
    if (m) {
      const day = [m[1].length === 2 ? "20" + m[1] : m[1], m[2].padStart(2, "0"), m[3].padStart(2, "0")].join(
        "-",
      );
      const dt = new Date(day + "T00:00:00Z");
      if (Number.isFinite(+dt) && dt.toISOString().startsWith(day)) set("paidAt", day, line.confidence);
      continue;
    }
    m = text.match(/^(?:상호명?|거래처명?|가맹점명|매장명|업체명|MERCHANT|STORE)\s*[:：]?\s*(.{2,60})$/i);
    if (m) {
      set("vendor", m[1].trim(), line.confidence);
      continue;
    }
    if (/적립|잔여|잔액|보유|예정|누적|회원|할인율|사용가능/.test(t)) continue;
    m = t
      .replace(/\(원\)/g, "")
      .match(/^([^0-9:₩+−\-]+)[:₩]?[-−]?(\d{1,10}|\d{1,3}(?:,\d{3}){1,3})(?:원|KRW)?$/);
    if (!m) {
      if (/^(포인트(사용|결제|차감|할인)|사용포인트)/.test(t)) mode = "review";
      continue;
    }
    const key = amountLabels.find(([, re]) => re.test(m![1]))?.[0];
    if (!key) continue;
    const amount = Number(m[2].replaceAll(",", ""));
    if (amount > 2147483647) continue;
    if (key === "pointsUsed" && amount > 0)
      mode = m[1].includes("할인") ? "discount" : m[1].includes("결제") ? "split" : "review";
    set(key, amount, line.confidence);
  }
  if (conflict.has("pointsUsed")) mode = "review";
  if (mode) fields.pointMode = mode;
  return { fields, confidence, regionCity: regions.size === 1 ? [...regions][0] : null };
}

// 합계 글자가 하나 빠졌을 때도 영수증 세부 금액과 결제수단이 각각 뒷받침하는 값만 대안으로 제시한다.
export function supportedTotal({ fields: f }: Analysis) {
  const { taxableSupply, vat, taxFree, deposit, cardPaid, pointsUsed, pointMode } = f;
  if (
    typeof taxableSupply !== "number" ||
    typeof vat !== "number" ||
    typeof taxFree !== "number" ||
    typeof cardPaid !== "number"
  )
    return;
  if (pointMode === "review" || (pointsUsed && !pointMode)) return;
  if (pointMode === "split" && typeof pointsUsed !== "number") return;
  const sum = taxableSupply + vat + taxFree + Number(deposit ?? 0);
  const charged = cardPaid + (pointMode === "split" ? Number(pointsUsed) : 0);
  if (sum > 0 && sum === charged && sum !== f.total) return sum;
}
