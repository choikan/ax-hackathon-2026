import 'server-only';
import type { Companion, ReceiptCreate, ReceiptRow } from './types';
import { signedUrl } from './supabase';
import { digits, toInt } from './http';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** API 요청(camelCase) → DB 행(snake_case). 보낸 항목만 넣는다. */
export function toDbRow(b: Partial<ReceiptCreate>): Record<string, unknown> {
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
  if (b.aiRaw !== undefined) {
    row.ai_raw = b.aiRaw;
    row.ai_status = b.aiRaw ? 'done' : 'failed';
  }
  return row;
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

export async function toApiRow(r: any): Promise<ReceiptRow> {
  const companions: Companion[] = (r.receipt_companions ?? []).map((c: any) =>
    c.external_name ? { externalName: c.external_name } : { employeeId: c.employee_id, employeeName: c.employee_name },
  );
  return {
    id: r.id,
    employeeId: r.employee_id,
    imagePath: r.image_path,
    imageUrl: await signedUrl(r.image_path),
    fields: {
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
    expenseAmount: r.expense_amount,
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
