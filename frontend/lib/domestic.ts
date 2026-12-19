// 국내 영수증의 상품 합계와 결제수단을 별도로 검산한다. 모든 금액은 원 단위다.
export const extraLabels = {
  pointsUsed: "포인트 사용액",
  cardPaid: "카드 승인금액",
  couponDiscount: "쿠폰 할인금액",
  deposit: "보증금",
};
export const extraKeys = Object.keys(extraLabels) as (keyof typeof extraLabels)[];
export const modeNames = {
  review: "구분이 어려워요 · 확인 필요",
  split: "결제수단으로 사용",
  discount: "합계에 이미 반영된 할인",
};
export type PointMode = keyof typeof modeNames;
export type Payment = Partial<Record<keyof typeof extraLabels, number>> & { pointMode?: PointMode };
export type Amounts = Payment & { total?: number; vat?: number; taxableSupply?: number; taxFree?: number };
export function isWon(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 2147483647;
}
export function isMode(v: unknown): v is PointMode {
  return v === "review" || v === "split" || v === "discount";
}
// 임의의 OCR 키, 문자열, 카드 정보는 저장하지 않는다. 값이 없는 항목은 생략한다.
export function paymentOf(raw: unknown): Payment {
  const out: Payment = {};
  if (!raw || typeof raw !== "object") return out;
  const data = raw as Record<string, unknown>;
  for (const k of extraKeys) if (isWon(data[k])) out[k] = data[k];
  if (out.pointsUsed) out.pointMode = isMode(data.pointMode) ? data.pointMode : "review";
  else if (out.pointsUsed == null && data.pointMode === "review") out.pointMode = "review";
  return out;
}
export function paymentError(raw: Payment) {
  if (
    extraKeys.some((k) => raw[k] !== undefined && !isWon(raw[k])) ||
    (raw.pointMode !== undefined && !isMode(raw.pointMode))
  )
    return "포인트와 결제 내역을 원 단위로 확인해 주세요.";
  if ((raw.pointMode === "split" || raw.pointMode === "discount") && !raw.pointsUsed)
    return "사용한 포인트를 원으로 환산한 금액을 입력해 주세요.";
}
const won = (n: number) => n.toLocaleString("ko-KR") + "원";
export function assessPayment(f: Amounts) {
  const { pointsUsed, pointMode, cardPaid, couponDiscount, deposit } = paymentOf(f);
  const { total, taxableSupply, taxFree, vat } = f;
  const sum =
    isWon(taxableSupply) && isWon(taxFree) && isWon(vat)
      ? taxableSupply + taxFree + vat + (deposit ?? 0)
      : null;
  const notes: string[] = [];
  let error = paymentError(f);
  if (isWon(total) && sum !== null && sum !== total) {
    const diff = sum - total;
    const discounts = [
      couponDiscount,
      pointsUsed,
      pointsUsed && couponDiscount ? pointsUsed + couponDiscount : undefined,
    ];
    if (diff > 0 && discounts.includes(diff))
      notes.push("세부 금액 합계와 총액이 " + won(diff) + " 달라요. 할인 전후 금액과 세액을 확인해 주세요.");
    else if (pointMode === "review")
      notes.push("세부 금액 합계와 총액이 달라요. 포인트 사용 내역과 세액을 확인해 주세요.");
    else error = "총액과 세부 금액 합계가 달라요. 봉투값과 보증금을 중복 입력하지 않았는지 확인해 주세요.";
  }
  if (pointMode === "review")
    notes.push(
      pointsUsed == null
        ? "포인트 사용액을 읽지 못했어요. 원화 금액을 확인해 주세요."
        : "포인트를 할인과 결제 중 어디에 적용했는지 확인해 주세요.",
    );
  if (pointMode === "split") {
    notes.push(
      cardPaid == null
        ? "실제 카드 승인금액을 확인해 주세요."
        : "포인트 결제분의 비용 인정 범위와 부가세를 재무팀에서 확인해 주세요.",
    );
  }
  if (isWon(total) && cardPaid != null && pointMode !== "review") {
    const paid = cardPaid + (pointMode === "split" ? pointsUsed! : 0);
    if (paid !== total)
      notes.push(
        "결제수단 합계 " +
          won(paid) +
          "과 영수증 합계 " +
          won(total) +
          "이 달라요. 추가 결제수단을 확인해 주세요.",
      );
  }
  if (isWon(total) && isWon(vat) && vat > total)
    error = "부가세가 총액보다 커요. 영수증 합계를 확인해 주세요.";
  return { sum, error, review: notes.join(" ") };
}
