import { modeNames, paymentOf, type Payment } from '@/lib/domestic';
import { needsReview } from '@/lib/receipts';
import * as XLSX from 'xlsx';
import { supabaseAdmin } from '@/lib/supabase';
import { fail, serverError } from '@/lib/http';
import type { ReceiptRow } from '@/lib/types';

export const runtime = 'nodejs';

/* eslint-disable @typescript-eslint/no-explicit-any */

const STATUS: Record<string, string> = { unverified: '검증 전', match: '정상', warn: '확인 필요', mismatch: '불일치', confirmed: '검증 완료' };
type Names = { account: Record<string, string>; project: Record<string, string> };
type Flat = Payment & {
  paidAt?: string | null; vendor?: string | null; bizNo?: string | null; approvalNo?: string | null;
  total?: number | null; taxableSupply?: number | null; taxFree?: number | null; vat?: number | null; expenseAmount?: number | null;
  accountCode?: string | null; subAccountCode?: string | null; projectId?: string | null; regionCity?: string | null;
  companionCount: number; verifyStatus: string;
};

function sheet(rows: Flat[], names: Names) {
  const nm = (m: Record<string, string>, c?: string | null) => (c ? m[c] ?? c : '');
  const data = rows.map((r) => ({
    결제일: r.paidAt ?? '',
    거래처: r.vendor ?? '',
    사업자번호: r.bizNo ?? '',
    승인번호: r.approvalNo ?? '',
    '총 결제금액': r.total ?? null,
    '과세 공급가액': r.taxableSupply ?? null,
    면세: r.taxFree ?? null,
    부가세: r.vat ?? null,
    '비용처리 금액': r.expenseAmount ?? null,
    계정과목: nm(names.account, r.accountCode),
    세부계정: nm(names.account, r.subAccountCode),
    프로젝트: nm(names.project, r.projectId),
    지역: r.regionCity ?? '',
    '동반 인원': r.companionCount,
    상태: STATUS[r.verifyStatus] ?? r.verifyStatus,
    '포인트 사용액': r.pointsUsed ?? null,
    '포인트 적용 방식': r.pointMode ? modeNames[r.pointMode] : '',
    '카드 승인금액': r.cardPaid ?? null,
    '쿠폰 할인금액': r.couponDiscount ?? null,
    보증금: r.deposit ?? null,
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [12, 20, 14, 12, 14, 14, 10, 10, 14, 14, 14, 18, 8, 10, 14, 16, 30, 16, 16, 12].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '영수증내역');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const d = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const filename = `영수증내역_${d}.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="receipts_${d}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

/** GET /api/export?employeeId=&month=YYYY-MM → 화면 표와 같은 열의 엑셀 (DB에서 읽음) */
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const db = supabaseAdmin();
    let q = db.from('receipts').select('*, receipt_companions(id)').order('paid_at', { ascending: false }).limit(5000);
    const emp = sp.get('employeeId');
    if (emp) q = q.eq('employee_id', emp);
    const month = sp.get('month');
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
      q = q.gte('paid_at', `${month}-01`).lt('paid_at', next);
    }
    const [{ data, error }, { data: acc }] = await Promise.all([q, db.from('accounts').select('code,name')]);
    if (error) throw error;
    const names: Names = { account: Object.fromEntries((acc ?? []).map((a: any) => [a.code, a.name])), project: {} };
    const rows: Flat[] = (data ?? []).map((r: any) => ({
      ...paymentOf(r.ai_raw?.mobilePayment),
      paidAt: r.paid_at, vendor: r.vendor, bizNo: r.biz_no, approvalNo: r.approval_no,
      total: r.total, taxableSupply: r.taxable_supply, taxFree: r.tax_free, vat: r.vat, expenseAmount: r.verify_status !== 'confirmed' && needsReview(r) ? null : r.expense_amount,
      accountCode: r.account_code, subAccountCode: r.sub_account_code, projectId: r.project_id, regionCity: r.region_city,
      companionCount: (r.receipt_companions ?? []).length, verifyStatus: r.verify_status,
    }));
    return sheet(rows, names);
  } catch (e) {
    return serverError(e);
  }
}

/** POST /api/export  body: { rows: ReceiptRow[], names } → 화면의 임시 데이터로 엑셀 (DB 안 씀) */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as { rows?: ReceiptRow[]; names?: Names } | null;
    if (!body || !Array.isArray(body.rows)) return fail('내보낼 내역이 없어요.');
    if (body.rows.length > 5000) return fail('한 번에 5,000건까지 내보낼 수 있어요.');
    const rows: Flat[] = body.rows.map((r) => ({ ...r.fields, ...r, companionCount: r.companionCount ?? 0 }));
    return sheet(rows, { account: body.names?.account ?? {}, project: body.names?.project ?? {} });
  } catch (e) {
    return serverError(e);
  }
}
