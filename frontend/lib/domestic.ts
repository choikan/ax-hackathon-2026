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
  split: "결제수단으로 사용 (총액은 포인트 차감 전)",
  discount: "총액에서 이미 차감됨",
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

/**
 * 포인트 회계 기준 (2026-12-19 멘토링): 개인 포인트로 낸 금액은 회사 비용이 아니다.
 *   비용 인정 결제금액 = 포인트 차감 전 구매금액 − 사용 포인트
 *   비용처리 금액     = 비용 인정 결제금액 − 영수증에 적힌 부가세 (부가세는 다시 계산하지 않는다)
 * total의 뜻은 pointMode가 정한다. split이면 포인트 차감 전 금액, discount면 이미 차감한 금액이다.
 * 그래서 포인트는 split에서만 한 번 뺀다. discount에서 또 빼면 이중 차감이 된다.
 * 구분이 불확실(review)하거나 계산이 음수가 되면 null: 임의로 정하지 않고 '확인 필요'로 둔다.
 */
export type PointCalc = { gross: number; points: number; paid: number; expense: number | null };
export function pointCalc(f: Amounts & { isForeign?: boolean | null }): PointCalc | null {
  const { total, vat } = f;
  if (!isWon(total)) return null;
  if (f.isForeign) return { gross: total, points: 0, paid: total, expense: total };
  const { pointsUsed, pointMode } = paymentOf(f);
  if (pointMode === "review" || (pointsUsed && !pointMode)) return null;
  const points = pointsUsed ?? 0;
  const gross = pointMode === "discount" ? total + points : total;
  const paid = gross - points;
  if (paid < 0 || gross > 2147483647) return null;
  const expense = isWon(vat) && paid - vat >= 0 ? paid - vat : null;
  return { gross, points, paid, expense };
}

/**
 * 공급가액+면세+부가세(+보증금) 합계가 포인트 기준으로 설명되는지.
 * ok: 합계가 total과 같거나, discount에서 합계가 포인트 차감 전 금액과 같음.
 * double: split인데 total이 이미 포인트를 뺀 금액으로 보임 (이중 차감 위험) → 확인 필요.
 */
export function sumByPoints(sum: number, f: Amounts): "ok" | "double" | "no" {
  if (!isWon(f.total)) return "no";
  if (sum === f.total) return "ok";
  const { pointsUsed, pointMode } = paymentOf(f);
  if (!pointsUsed) return "no";
  if (pointMode === "discount" && sum === f.total + pointsUsed) return "ok";
  if (pointMode === "split" && sum === f.total + pointsUsed) return "double";
  return "no";
}

export function assessPayment(f: Amounts) {
  const { pointsUsed, pointMode, cardPaid, couponDiscount, deposit } = paymentOf(f);
  const { total, taxableSupply, taxFree, vat } = f;
  const sum =
    isWon(taxableSupply) && isWon(taxFree) && isWon(vat)
      ? taxableSupply + taxFree + vat + (deposit ?? 0)
      : null;
  const notes: string[] = [];
  let error = paymentError(f);
  const bySum = sum === null ? "no" : sumByPoints(sum, f);
  if (bySum === "double")
    notes.push(
      "포인트를 이미 뺀 금액이 총액에 들어간 것 같아요. 결제수단으로 쓴 포인트라면 총액은 포인트 차감 전 금액 " +
        won(sum!) +
        "이어야 해요. 영수증 합계가 이미 차감된 금액이면 '총액에서 이미 차감됨'으로 바꿔 주세요.",
    );
  else if (isWon(total) && sum !== null && sum !== total && bySum !== "ok") {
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
  if (isWon(total) && cardPaid != null && pointMode !== "review") {
    const paid = cardPaid + (pointMode === "split" ? pointsUsed! : 0);
    if (paid !== total)
      notes.push(
        pointMode === "split" && cardPaid === total
          ? "카드 승인금액이 총액과 같아요. 총액이 이미 포인트를 뺀 금액이면 '총액에서 이미 차감됨'으로 바꿔 주세요."
          : pointMode === "discount" && pointsUsed && cardPaid + pointsUsed === total
            ? "카드 승인금액이 총액보다 포인트만큼 적어요. 총액이 포인트 차감 전 금액이면 '결제수단으로 사용'으로 바꿔 주세요."
            : "결제수단 합계 " +
              won(paid) +
              "과 영수증 합계 " +
              won(total) +
              "이 달라요. 추가 결제수단을 확인해 주세요.",
      );
  }
  if (pointsUsed && pointMode !== "review" && isWon(total) && isWon(vat) && pointCalc(f)?.expense == null)
    notes.push("포인트 사용액이 커서 비용처리 금액이 0원보다 작아요. 회계 기준에 없는 경우라 재무팀 확인이 필요해요.");
  if (isWon(total) && isWon(vat) && vat > total)
    error = "부가세가 총액보다 커요. 영수증 합계를 확인해 주세요.";
  return { sum, error, review: notes.join(" ") };
}
