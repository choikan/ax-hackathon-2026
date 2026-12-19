// 금액·부가세·사업자번호 규칙. AI는 값을 읽기만 하고, 맞고 틀림은 여기서 판정한다.
import { paymentOf, pointCalc, sumByPoints } from './domestic';
import type { AiResult, CheckStatus, FieldCheck, ReceiptFields } from './types';

export type ReceiptInput = { [K in keyof ReceiptFields]?: ReceiptFields[K] | null };

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 사업자등록번호 체크섬. 하이픈은 무시한다. */
export function isValidBizNo(bizNo: string): boolean {
  const d = bizNo.replace(/\D/g, '');
  if (d.length !== 10 || /^0+$/.test(d)) return false;
  const n = [...d].map(Number);
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  const sum = w.reduce((s, x, i) => s + x * n[i], 0) + Math.floor((n[8] * 5) / 10);
  return (10 - (sum % 10)) % 10 === n[9];
}

/**
 * 비용처리 금액 = (포인트 차감 전 구매금액 − 사용 포인트) − 영수증 부가세. 해외 영수증은 전액.
 * 포인트 구분이 불확실하거나 계산할 수 없으면 null (확인 필요). 계산식은 domestic.ts pointCalc.
 */
export function expenseAmount(r: ReceiptInput): number | null {
  if (!isNum(r.total)) return null;
  if (r.isForeign) return r.total;
  return pointCalc(clean(r))?.expense ?? null;
}

const clean = (r: ReceiptInput) => ({
  ...paymentOf(r), total: r.total ?? undefined, vat: r.vat ?? undefined,
  taxableSupply: r.taxableSupply ?? undefined, taxFree: r.taxFree ?? undefined,
});

/** 영수증 안의 값끼리 맞는지 검사. 값이 비어 판정할 수 없으면 mismatch가 아니라 warn. */
export function checkRules(r: ReceiptInput): FieldCheck[] {
  const checks: FieldCheck[] = [];
  const { total, taxableSupply: supply, vat } = r;
  const taxFree = r.taxFree ?? 0;

  if (r.isForeign) {
    checks.push({
      field: 'rule:vat', label: '부가세 검증', receipt: vat ?? undefined,
      status: vat ? 'mismatch' : 'ok',
      message: vat ? '해외 영수증은 부가세가 0이어야 합니다.' : undefined,
    });
    return checks; // 국내 합계·사업자번호 규칙은 해당 없음
  }

  if (isNum(total) && isNum(supply) && isNum(vat)) {
    const sum = supply + vat + taxFree + (r.deposit ?? 0);
    const rest = total - sum;
    const ok = rest === 0 || (rest < 0 && rest > -10); // 10원 미만 단수할인 허용
    // 포인트 기준: discount면 합계=포인트 차감 전 금액이 정상, split인데 그러면 이중 차감 의심
    const byPoints = sumByPoints(sum, clean(r));
    const pointsOk = !ok && byPoints === 'ok';
    const double = !ok && byPoints === 'double';
    const explained = !pointsOk && rest < 0 && [r.pointsUsed, r.couponDiscount, (r.pointsUsed ?? 0) + (r.couponDiscount ?? 0)].includes(-rest);
    const bag = rest > 0 && rest <= 500 && rest % 10 === 0;
    checks.push({
      field: 'rule:sum', label: '합계 검증', receipt: total,
      status: ok || pointsOk ? 'ok' : bag || explained || double ? 'warn' : 'mismatch',
      message: ok ? undefined
        : pointsOk ? `포인트 ${(r.pointsUsed ?? 0).toLocaleString('ko-KR')}원을 빼기 전 금액과 일치합니다.`
        : double ? '총액이 이미 포인트를 뺀 금액으로 보여요. 포인트 차감 전·후 금액을 확인해 주세요.'
        : explained ? '포인트·쿠폰 적용 전후 금액을 확인해 주세요.'
        : bag ? `${rest}원이 남습니다. 봉투값이면 면세 금액에 더해 주세요.`
        : `공급가액+부가세+면세 합계 ${sum.toLocaleString('ko-KR')}원이 총액과 다릅니다.`,
    });
  } else {
    checks.push({ field: 'rule:sum', label: '합계 검증', status: 'warn', message: '금액이 비어 있어 합계를 확인할 수 없습니다.' });
  }

  if (r.pointMode === 'review' || (r.pointsUsed && !r.pointMode)) {
    checks.push({ field: 'pointsUsed', label: '포인트 사용', receipt: r.pointsUsed ?? undefined, status: 'warn',
      message: r.pointsUsed == null ? '포인트 사용액을 읽지 못했어요. 확인이 필요합니다.' : '포인트가 총액에 이미 차감됐는지 확인이 필요합니다.' });
  } else if (r.pointsUsed && (r.pointMode === 'split' || r.pointMode === 'discount')) {
    const calc = pointCalc(clean(r));
    const card = r.cardPaid;
    const cardOk = card == null || !calc || card === calc.paid;
    checks.push({
      field: 'pointsUsed', label: '포인트 사용', receipt: r.pointsUsed,
      status: calc && calc.expense != null && cardOk ? 'ok' : 'warn',
      message: !calc || calc.expense == null ? '포인트를 뺀 금액이 부가세보다 작아요. 회계 기준에 없는 경우라 확인이 필요합니다.'
        : !cardOk ? `카드 승인금액 ${card!.toLocaleString('ko-KR')}원이 포인트 차감 후 금액 ${calc.paid.toLocaleString('ko-KR')}원과 달라요. 포인트 차감 전·후 금액을 확인해 주세요.`
        : `포인트 차감 전 ${calc.gross.toLocaleString('ko-KR')}원 − 포인트 ${calc.points.toLocaleString('ko-KR')}원 = 비용 인정 ${calc.paid.toLocaleString('ko-KR')}원`,
    });
  }
  if (isNum(supply) && isNum(vat)) {
    const expected = Math.round(supply * 0.1);
    const ok = Math.abs(vat - expected) <= 1; // 원 단위 오차 허용
    checks.push({
      field: 'rule:vat', label: '부가세 검증', receipt: vat, status: ok ? 'ok' : 'mismatch',
      message: ok ? undefined : `공급가액의 10%는 ${expected.toLocaleString('ko-KR')}원입니다.`,
    });
  } else {
    checks.push({ field: 'rule:vat', label: '부가세 검증', status: 'warn', message: '공급가액 또는 부가세가 비어 있습니다.' });
  }

  if (r.bizNo) {
    const ok = isValidBizNo(r.bizNo);
    checks.push({
      field: 'rule:bizNo', label: '사업자번호 검증', receipt: r.bizNo, status: ok ? 'ok' : 'mismatch',
      message: ok ? undefined : '유효하지 않은 사업자번호입니다.',
    });
  } else {
    checks.push({ field: 'rule:bizNo', label: '사업자번호 검증', status: 'warn', message: '사업자번호가 비어 있습니다.' });
  }
  return checks;
}

const AI_FIELDS: [keyof ReceiptFields, string][] = [
  ['bizNo', '사업자번호'], ['vendor', '거래처'], ['paidAt', '결제일자'], ['approvalNo', '승인번호'],
  ['total', '총액'], ['taxableSupply', '공급가액'], ['taxFree', '면세'], ['vat', '부가세'],
];

/** 입력 값과 AI가 읽은 값 비교. 사원이 바르게 고쳤을 수 있으므로 다르면 warn. */
export function checkAgainstAi(r: ReceiptInput, ai: AiResult): FieldCheck[] {
  const norm = (f: string, v: unknown) =>
    f === 'bizNo' || f === 'approvalNo' ? String(v).replace(/[\s-]/g, '') : typeof v === 'string' ? v.trim() : v;
  const checks: FieldCheck[] = [];
  for (const [field, label] of AI_FIELDS) {
    const a = ai.fields[field] as string | number | null | undefined;
    const v = r[field] as string | number | null | undefined;
    if (a == null || a === '') continue;
    const same = v != null && norm(field, v) === norm(field, a);
    checks.push({
      field, label, receipt: v ?? undefined, ai: a, status: same ? 'ok' : 'warn',
      message: same ? undefined : '입력 값이 AI가 읽은 값과 다릅니다.',
    });
  }
  return checks;
}

export function overallOf(checks: FieldCheck[]): CheckStatus {
  if (checks.some((c) => c.status === 'mismatch')) return 'mismatch';
  if (checks.length === 0 || checks.some((c) => c.status === 'warn')) return 'warn';
  return 'ok';
}
