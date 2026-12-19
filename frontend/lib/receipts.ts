import 'server-only';
import { assessPayment, extraKeys, paymentOf, pointCalc, type Payment } from './domestic';
import type { Companion, ReceiptCreate, ReceiptRow } from './types';
import { signedUrl } from './supabase';
import { digits, toInt } from './http';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** API 요청(camelCase) → DB 행(snake_case). 보낸 항목만 넣는다. */
export function toDbRow(b: Partial<ReceiptCreate>, before?: Record<string, any>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  const set = (k: string, v: unknown) => {
    if (v !== undefined) row[k] = v;
  };
  set('employee_id', b.employeeId);
  set('image_path', b.imagePath);
  set('image_hash', b.imageHash);
  set('biz_no', b.bizNo === undefined ? undefined : digits(b.bizNo));
  set('vendor', b.vendor);
  set('paid_at', b.paidAt || (b.paidAt === undefined ? undefined : null));
  set('approval_no', b.approvalNo);
  set('total', b.total === undefined ? undefined : toInt(b.total));
  set('taxable_supply', b.taxableSupply === undefined ? undefined : toInt(b.taxableSupply));
  set('tax_free', b.taxFree === undefined ? undefined : toInt(b.taxFree) ?? 0);
  set('vat', b.vat === undefined ? undefined : toInt(b.vat) ?? 0);
  set('account_code', b.accountCode || (b.accountCode === undefined ? undefined : null));
  set('sub_account_code', b.subAccountCode || (b.subAccountCode === undefined ? undefined : null));
  set('project_id', b.projectId);
  set('address', b.address);
  set('region_city', b.regionCity);
  set('is_foreign', b.isForeign);
  set('currency', b.currency);
  set('items', b.items);
  // 이미 있는 JSON 열에 사용자 확인 결제내역을 별도 보관한다. AI 판독값(fields)과 섞지 않는다.
  const payment = paymentOf({ ...paymentOf(before?.ai_raw?.mobilePayment), ...b });
  const changed = extraKeys.some(k => b[k] !== undefined) || b.pointMode !== undefined;
  if (changed || b.aiRaw !== undefined) {
    const raw = b.aiRaw === undefined ? before?.ai_raw : b.aiRaw;
    const meta = { ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) };
    delete meta.mobilePayment;
    if (Object.keys(payment).length) meta.mobilePayment = payment;
    row.ai_raw = Object.keys(meta).length ? meta : null;
    if (b.aiRaw !== undefined) row.ai_status = b.aiRaw ? 'done' : 'failed';
  }
  if (needsReview({ ...before, ...row }, payment)) row.verify_status = 'warn';
  return row;
}

export function needsReview(r: Record<string, any>, payment: Payment = paymentOf(r.ai_raw?.mobilePayment)) {
  if (!Object.keys(payment).length) return false;
  const result = assessPayment({ ...payment, total: r.total, taxableSupply: r.taxable_supply, taxFree: r.tax_free, vat: r.vat });
  return !!(result.review || result.error);
}
export function companionRows(receiptId: string, list: Companion[] = []) {
  return list
    .map((c) =>
      'externalName' in c
        ? c.externalName?.trim()
          ? { receipt_id: receiptId, external_name: c.externalName.trim() }
          : null
        : c.employeeId
          ? { receipt_id: receiptId, employee_id: c.employeeId, employee_name: c.employeeName }
          : null,
    )
    .filter(Boolean) as Record<string, unknown>[];
}

/**
 * 비용처리 금액. DB 계산 컬럼(expense_amount = 총액 − 부가세)은 포인트를 모르므로,
 * 포인트를 쓴 건은 (포인트 차감 전 구매금액 − 포인트) − 영수증 부가세로 다시 계산한다.
 * 포인트 구분이 불확실하면 확인 전에는 비워 둔다 (임의로 비용 인정하지 않음).
 */
export function expenseOf(r: Record<string, any>): number | null {
  const payment = paymentOf(r.ai_raw?.mobilePayment);
  if (r.verify_status !== 'confirmed' && needsReview(r, payment)) return null;
  if (r.is_foreign || (!payment.pointsUsed && payment.pointMode !== 'review')) return r.expense_amount ?? null;
  const calc = pointCalc({ ...payment, total: r.total ?? undefined, vat: r.vat ?? 0 });
  return calc?.expense ?? null;
}

export async function toApiRow(r: any): Promise<ReceiptRow> {
  const companions: Companion[] = (r.receipt_companions ?? []).map((c: any) =>
    c.external_name ? { externalName: c.external_name } : { employeeId: c.employee_id, employeeName: c.employee_name },
  );
  return {
    id: r.id,
    employeeId: r.employee_id,
    imagePath: r.image_path,
    imageUrl: /^(private-receipts|manual)\//.test(r.image_path) ? null : await signedUrl(r.image_path),
    fields: {
      ...paymentOf(r.ai_raw?.mobilePayment),
      bizNo: r.biz_no ?? undefined,
      vendor: r.vendor ?? undefined,
      paidAt: r.paid_at ?? undefined,
      approvalNo: r.approval_no ?? undefined,
      total: r.total ?? undefined,
      taxableSupply: r.taxable_supply ?? undefined,
      taxFree: r.tax_free ?? undefined,
      vat: r.vat ?? undefined,
      address: r.address ?? undefined,
      isForeign: r.is_foreign ?? undefined,
      currency: r.currency ?? undefined,
      items: r.items ?? undefined,
    },
    expenseAmount: expenseOf(r),
    accountCode: r.account_code,
    subAccountCode: r.sub_account_code,
    projectId: r.project_id,
    regionCity: r.region_city,
    aiStatus: r.ai_status,
    aiSource: r.ai_raw?.source === 'web' ? 'web' : r.ai_raw?.source === 'mobile' ? 'mobile' : null,
    verifyStatus: r.verify_status,
    companions,
    companionCount: companions.length,
    createdAt: r.created_at,
  };
}

export const RECEIPT_SELECT = '*, receipt_companions(*)';
