import 'server-only';
import { assessPayment, extraKeys, extraLabels, modeNames, paymentOf, pointCalc, sumByPoints, type Payment } from './domestic';
import type { CheckStatus, FieldCheck, ReceiptFields, VerifyResult } from './types';
import { digits, toInt } from './http';

/* eslint-disable @typescript-eslint/no-explicit-any */

// 영수증 1건 검증: 사원 입력 · AI 판독 · ERP 전표를 나란히 비교한다.
// 판정 기준은 C의 검증 엔진(ai/match.py)과 맞춘다: 금액은 1원 차이도 불일치, 못 읽은 값은 0으로 채우지 않고 '확인 필요'.

type Num = number | null;
export type Side = { vendor: string | null; bizNo: string | null; paidAt: string | null; total: Num; taxableSupply: Num; taxFree: Num; vat: Num };
export type Voucher = Side & { id: string; voucherNo: string | null; expenseAmount: Num };

/** 사업자등록번호 체크섬. 맞으면 숫자 10자리, 아니면 null */
export function validBizNo(v: unknown): string | null {
  const d = digits(v);
  if (!d || d.length !== 10 || !Number(d)) return null;
  const n = [...d].map(Number);
  const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  const t = w.reduce((a, x, i) => a + x * n[i], 0) + Math.floor((n[8] * 5) / 10);
  return (10 - (t % 10)) % 10 === n[9] ? d : null;
}

const date = (v: unknown) => (v ? String(v).slice(0, 10) : null);

/** DB receipts 행 → 사원 입력값 */
export function fromReceipt(r: any): Side & Payment {
  return { ...paymentOf(r.ai_raw?.mobilePayment), vendor: r.vendor ?? null, bizNo: digits(r.biz_no), paidAt: date(r.paid_at), total: r.total ?? null, taxableSupply: r.taxable_supply ?? null, taxFree: r.tax_free ?? null, vat: r.vat ?? null };
}

/**
 * ai_raw → AI 판독값. 두 모양을 받는다:
 * - 웹 AI(lib/ai.ts)·스펙 AiResult: { fields: { vendor, bizNo, paidAt, total, taxableSupply, taxFree, vat } }
 * - 검증 엔진 /api/ocr: { receipts: [{ vendor, biz_no, pay_date, total, supply, vat, tax_free }] }
 */
export function fromAi(raw: any): Side | null {
  if (!raw || typeof raw !== 'object') return null;
  const f: Partial<ReceiptFields> | undefined = raw.fields;
  if (f && typeof f === 'object') {
    return { vendor: f.vendor ?? null, bizNo: digits(f.bizNo), paidAt: date(f.paidAt), total: toInt(f.total), taxableSupply: toInt(f.taxableSupply), taxFree: toInt(f.taxFree), vat: toInt(f.vat) };
  }
  const e = Array.isArray(raw.receipts) ? raw.receipts[0] : raw.vendor !== undefined || raw.total !== undefined ? raw : null;
  if (!e || e.error) return null;
  return { vendor: e.vendor ?? null, bizNo: digits(e.biz_no), paidAt: date(e.pay_date), total: toInt(e.total), taxableSupply: toInt(e.supply), taxFree: toInt(e.tax_free), vat: toInt(e.vat) };
}

/** DB erp_vouchers 행 → 전표값 */
export function fromVoucher(v: any): Voucher {
  return {
    id: v.id, voucherNo: v.voucher_no ?? null, vendor: v.vendor ?? null, bizNo: digits(v.biz_no), paidAt: date(v.paid_at),
    total: v.total ?? null, taxableSupply: v.taxable_supply ?? null, taxFree: v.tax_free ?? null, vat: v.vat ?? null,
    expenseAmount: toInt(v.raw?.expenseAmount),
  };
}

/** 후보 전표 중 이 영수증의 짝: 같은 날 + 같은 총액 → 같은 사업자번호 + 같은 날 → 같은 총액(날짜 ±3일) */
export function pickVoucher(r: Side & Payment, list: Voucher[]): Voucher | null {
  const near = (a: string | null, b: string | null, days: number) =>
    !!a && !!b && Math.abs(Date.parse(a) - Date.parse(b)) <= days * 86400000;
  // 포인트를 쓴 건은 ERP에 포인트를 뺀 금액(비용 인정 결제금액)이 적히므로 그 금액으로 먼저 찾는다
  const paid = pointCalc({ ...paymentOf(r), total: r.total ?? undefined })?.paid;
  return (
    list.find((v) => paid != null && paid !== r.total && v.total === paid && v.paidAt === r.paidAt) ??
    list.find((v) => r.total != null && v.total === r.total && v.paidAt === r.paidAt) ??
    list.find((v) => r.bizNo && v.bizNo === r.bizNo && v.paidAt === r.paidAt) ??
    list.find((v) => r.total != null && v.total === r.total && near(v.paidAt, r.paidAt, 3)) ??
    null
  );
}

const norm = (s: string | null) => (s ?? '').replace(/\(주\)|㈜|주식회사|\s/g, '').toLowerCase();

const rank: Record<CheckStatus, number> = { ok: 0, warn: 1, mismatch: 2 };

export function buildChecks(receiptId: string, me: Side & Payment, ai: Side | null, v: Voucher | null): VerifyResult {
  const checks: FieldCheck[] = [];
  const payment = paymentOf(me);
  const { review, error } = assessPayment({ ...payment, total: me.total ?? undefined,
    taxableSupply: me.taxableSupply ?? undefined, taxFree: me.taxFree ?? undefined, vat: me.vat ?? undefined });
  const warning = review || error;
  const amounts = { ...payment, total: me.total ?? undefined, vat: me.vat ?? undefined };
  const calc = pointCalc(amounts); // null이면 포인트 구분 불확실 → 금액 비교는 '확인 필요'
  const points = payment.pointsUsed ?? 0;
  const usedPoints = points > 0 || payment.pointMode === 'review';
  const wonText = (n: number) => n.toLocaleString('ko-KR') + '원';
  const val = (x: string | number | null | undefined) => (x === null || x === undefined || x === '' ? undefined : x);

  // 1) 항목별 비교. 금액은 1원 차이도 불일치, 거래처 표기·사업자번호만 다르면 참고(warn)
  const fields: { field: FieldCheck['field']; label: string; key: keyof Side; money: boolean }[] = [
    { field: 'paidAt', label: '결제일', key: 'paidAt', money: false },
    { field: 'vendor', label: '거래처', key: 'vendor', money: false },
    { field: 'bizNo', label: '사업자번호', key: 'bizNo', money: false },
    { field: 'total', label: usedPoints ? '결제금액 (포인트 제외)' : '총 결제금액', key: 'total', money: true },
    { field: 'taxableSupply', label: '과세 공급가액', key: 'taxableSupply', money: true },
    { field: 'vat', label: '부가세', key: 'vat', money: true },
  ];
  for (const f of fields) {
    const a = me[f.key], b = ai?.[f.key] ?? null, c = v?.[f.key] ?? null;
    const others = [b, c].filter((x) => x !== null);
    let status: CheckStatus = 'ok';
    let message: string | undefined;
    if (a === null) {
      if (others.length) { status = 'warn'; message = '사원 입력값이 비어 있어요'; }
    } else if (f.key === 'vendor') {
      if (others.some((x) => norm(x as string) !== norm(a as string))) { status = 'warn'; message = '거래처 표기가 달라요 (참고)'; }
    } else if (f.key === 'bizNo') {
      if (others.some((x) => x !== a)) { status = 'warn'; message = '사업자번호가 달라요 (참고)'; }
    } else if (f.key === 'total' && usedPoints) {
      // ERP 결제금액은 포인트를 뺀 비용 인정 결제금액과 비교한다. 포인트를 두 번 빼지 않는다.
      if (b !== null && b !== a) { status = 'warn'; message = 'AI 판독 총액과 달라요. 영수증 원본을 확인해 주세요'; }
      if (!calc) {
        status = 'warn';
        message = '포인트 사용액이나 차감 여부가 불확실해 결제금액을 확정할 수 없어요 (확인 필요)';
      } else if (c !== null && c !== calc.paid) {
        status = 'mismatch';
        message = c === calc.gross
          ? `ERP에 포인트 ${wonText(points)}이 반영되지 않았어요. 수정 권장값 ${wonText(calc.paid)}`
          : `전표와 ${wonText(Math.abs(calc.paid - Number(c)))} 차이. 수정 권장값 ${wonText(calc.paid)} (포인트 차감 전 ${wonText(calc.gross)} − 포인트 ${wonText(points)})`;
      }
      checks.push({ field: f.field, label: f.label, receipt: calc?.paid ?? val(a), ai: val(b), voucher: val(c), status, message });
      continue;
    } else if (c !== null && c !== a) {
      status = 'mismatch';
      message = f.money ? `전표와 ${Math.abs(Number(a) - Number(c)).toLocaleString('ko-KR')}원 차이. 수정 권장값 ${wonText(Number(a))} (영수증 기재값)` : '전표와 달라요';
    } else if (b !== null && b !== a) {
      status = 'warn';
      message = 'AI 판독값과 달라요. 영수증 원본을 확인해 주세요';
    }
    checks.push({ field: f.field, label: f.label, receipt: val(a), ai: val(b), voucher: val(c), status, message });
  }

  for (const field of extraKeys) {
    if (payment[field] != null) checks.push({field, label: extraLabels[field], receipt: payment[field], status: 'ok'});
  }
  if (payment.pointMode || (warning && Object.keys(payment).length)) {
    checks.push({ field: 'pointMode', label: '결제 내역', receipt: payment.pointMode ? modeNames[payment.pointMode] : undefined,
      status: warning ? 'warn' : 'ok', message: warning || undefined });
  }
  // 2) 비용처리 금액 = (포인트 차감 전 구매금액 − 포인트) − 영수증 부가세 vs 전표 비용행
  const exp = usedPoints ? calc?.expense ?? null : me.total !== null ? me.total - (me.vat ?? 0) : null;
  if (usedPoints && v?.expenseAmount != null && exp === null) {
    checks.push({ field: 'expenseAmount', label: '비용처리 금액', voucher: v.expenseAmount, status: 'warn', message: '포인트 처리 기준을 적용할 수 없어 비용처리 금액을 확정하지 못했어요 (확인 필요)' });
  } else if (v?.expenseAmount != null && exp !== null) {
    const ok = v.expenseAmount === exp;
    const withPoints = usedPoints && calc && me.vat !== null && v.expenseAmount === calc.gross - me.vat;
    checks.push({ field: 'expenseAmount', label: review ? '비용처리 금액 (임시)' : '비용처리 금액', receipt: exp, voucher: v.expenseAmount, status: ok ? 'ok' : 'mismatch',
      message: ok ? undefined : withPoints ? `ERP 비용에 포인트 ${wonText(points)}이 포함됐어요. 수정 권장값 ${wonText(exp)}` : `전표 비용 ${wonText(Math.abs(v.expenseAmount - exp))} 차이. 수정 권장값 ${wonText(exp)}` });
  }

  // 3) 규칙 검산 (사원 입력 기준). discount면 합계 = 포인트 차감 전 금액도 정상
  if (me.total !== null && me.taxableSupply !== null) {
    const sum = me.taxableSupply + (me.taxFree ?? 0) + (me.vat ?? 0) + (payment.deposit ?? 0);
    const by = sumByPoints(sum, amounts);
    checks.push({ field: 'rule:sum', label: '합계 검산', receipt: sum, voucher: me.total, status: by === 'ok' ? 'ok' : 'warn',
      message: by === 'ok' ? (sum === me.total ? undefined : `포인트 ${wonText(points)} 차감 전 금액과 일치`)
        : by === 'double' ? '총액이 이미 포인트를 뺀 금액으로 보여요. 포인트 이중 차감 여부를 확인해 주세요'
        : `공급가액+면세+부가세+보증금 = ${wonText(sum)}, 총액과 달라요 (봉투값·할인 확인)` });
  }
  if (me.taxableSupply !== null && me.vat !== null && me.vat > 0) {
    const ok = Math.abs(me.taxableSupply * 0.1 - me.vat) <= 1;
    checks.push({ field: 'rule:vat', label: '부가세 10%', receipt: me.vat, status: ok ? 'ok' : 'warn', message: ok ? undefined : `공급가액의 10%(${Math.round(me.taxableSupply * 0.1).toLocaleString('ko-KR')}원)와 달라요` });
  }
  if (me.bizNo) {
    const ok = !!validBizNo(me.bizNo);
    checks.push({ field: 'rule:bizNo', label: '사업자번호 형식', receipt: me.bizNo, status: ok ? 'ok' : 'warn', message: ok ? undefined : '체크섬이 맞지 않아요. 잘못 읽었을 수 있어요' });
  }

  // 4) 전표를 못 찾음 / 필수값 누락
  if (!v) checks.push({ field: 'total', label: 'ERP 전표', status: 'warn', message: '맞는 전표를 찾지 못했어요 (전표 누락 또는 아직 전표 미적재)' });
  if (me.total === null || me.paidAt === null) checks.push({ field: me.total === null ? 'total' : 'paidAt', label: '필수값', status: 'warn', message: '결제일이나 총액이 비어 있어 확인이 필요해요' });

  const overall = checks.reduce<CheckStatus>((o, c) => (rank[c.status] > rank[o] ? c.status : o), 'ok');
  return { receiptId, checks, overall };
}
