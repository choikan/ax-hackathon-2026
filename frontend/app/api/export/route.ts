import { modeNames, paymentOf, pointCalc } from '@/lib/domestic';
import * as XLSX from 'xlsx';
import { supabaseAdmin } from '@/lib/supabase';
import { fail, serverError } from '@/lib/http';
import { denyUnlessAdmin } from '@/lib/guard';
import { toApiRow, RECEIPT_SELECT } from '@/lib/receipts';
import { erpDepts, erpEnabled } from '@/lib/erp';
import type { ReceiptRow } from '@/lib/types';

export const runtime = 'nodejs';

/* eslint-disable @typescript-eslint/no-explicit-any */

// 재무팀 제공 '모바일앱입력목록 양식' 열 순서 그대로 (ERP 전표 입력 참고용).
// 카드사용자는 사원 이름, 카드사용부서·코스트센터는 소속 부서. 카드번호는 다루지 않는다.
const COLS = ['승인일', '휴일여부', '요일', '승인번호', '승인취소 여부', '국내외구분', '가맹점명', '가맹점 사업자번호', '가맹점종류', '승인금액', '부가세', '부가세환급대상여부', '부가세여부', '면세여부', '불공제여부', '합계금액', '공급가액', '비용계정', '비용구분', '관리항목1', '관리항목값1', '관리항목2', '관리항목값2', '카드사용자', '카드사용부서', '코스트센터'] as const;
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
type Names = { account: Record<string, string>; project: Record<string, string> };
type Depts = Record<string, string>;

/** 사원 ID('부서번호:이름' 또는 기타) → 이름·부서 */
function personOf(employeeId: string, depts: Depts) {
  const m = /^(\d+):(.+)$/.exec(employeeId ?? '');
  if (m) return { name: m[2], dept: depts[m[1]] ?? '' };
  return { name: employeeId === 'demo-employee' ? '데모 사원' : employeeId ?? '', dept: '' };
}

function bizNo(v?: string | null) {
  const d = (v ?? '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : v ?? '';
}

/** 회사가 실제 결제한 금액 = 포인트 차감 전 구매금액 − 사용 포인트. 포인트 구분이 불확실하면 영수증 총액 (상태는 확인 필요) */
const paidOf = (r: ReceiptRow) => pointCalc(r.fields ?? {})?.paid ?? r.fields?.total ?? null;

function line(r: ReceiptRow, names: Names, depts: Depts) {
  const f = r.fields ?? {};
  const day = f.paidAt ? new Date(`${f.paidAt}T00:00:00Z`).getUTCDay() : null;
  const acc = r.accountCode ? names.account[r.accountCode] ?? r.accountCode : '';
  const sub = r.subAccountCode ? names.account[r.subAccountCode] ?? r.subAccountCode.split('/').pop() : '';
  const vat = f.vat ?? 0;
  const p = personOf(r.employeeId, depts);
  return {
    승인일: f.paidAt ?? '',
    휴일여부: day === null ? '' : day === 0 || day === 6 ? 'Y' : 'N', // 주말만 판단 (공휴일 목록 없음)
    요일: day === null ? '' : DAYS[day],
    승인번호: f.approvalNo ?? '',
    '승인취소 여부': 'N',
    국내외구분: f.isForeign ? '해외' : '국내',
    가맹점명: f.vendor ?? '',
    '가맹점 사업자번호': bizNo(f.bizNo),
    가맹점종류: '',
    승인금액: paidOf(r),
    부가세: vat,
    부가세환급대상여부: vat > 0 ? 'Y' : 'N',
    부가세여부: vat > 0 ? 'Y' : 'N',
    면세여부: (f.taxFree ?? 0) > 0 ? 'Y' : 'N',
    불공제여부: f.isForeign ? 'Y' : '',
    합계금액: paidOf(r),
    공급가액: f.taxableSupply ?? 0,
    비용계정: acc,
    비용구분: acc.startsWith('(판)') ? '판관' : acc.startsWith('(제)') ? '제조' : '',
    관리항목1: '거래처',
    관리항목값1: f.vendor ?? '',
    관리항목2: '계정세목',
    관리항목값2: sub,
    카드사용자: p.name,
    카드사용부서: p.dept,
    코스트센터: p.dept,
  };
}

/** 개인별·부서별 건수·합계 (월말 취합) */
function summary(rows: ReceiptRow[], depts: Depts) {
  const by = new Map<string, { 구분: string; 이름: string; 부서: string; 건수: number; 총결제금액: number; 부가세: number; 비용처리금액: number }>();
  const add = (key: string, base: { 구분: string; 이름: string; 부서: string }, r: ReceiptRow) => {
    const x = by.get(key) ?? { ...base, 건수: 0, 총결제금액: 0, 부가세: 0, 비용처리금액: 0 };
    x.건수 += 1;
    x.총결제금액 += paidOf(r) ?? 0;
    x.부가세 += r.fields?.vat ?? 0;
    x.비용처리금액 += r.expenseAmount ?? 0;
    by.set(key, x);
  };
  for (const r of rows) {
    const p = personOf(r.employeeId, depts);
    add('d:' + (p.dept || '-'), { 구분: '부서별', 이름: '', 부서: p.dept || '-' }, r);
    add('p:' + r.employeeId, { 구분: '개인별', 이름: p.name, 부서: p.dept || '-' }, r);
  }
  return [...by.values()].sort((a, b) => a.구분.localeCompare(b.구분) || a.부서.localeCompare(b.부서) || a.이름.localeCompare(b.이름));
}

function book(rows: ReceiptRow[], names: Names, depts: Depts, label: string) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.map((r) => line(r, names, depts)), { header: [...COLS] });
  ws['!cols'] = COLS.map((c) => ({ wch: Math.max(8, c.length * 2) }));
  XLSX.utils.book_append_sheet(wb, ws, '입력목록');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summary(rows, depts)), '월말 합계');
  // 재무팀의 ERP 입력목록 26열과 월말 합계는 그대로 유지한다.
  const detail = rows.map((r, index) => {
    const p = paymentOf(r.fields);
    const calc = pointCalc(r.fields);
    return {
      '입력목록 행': index + 2,
      결제일: r.fields.paidAt ?? '',
      거래처: r.fields.vendor ?? '',
      지역: r.regionCity ?? '',
      '총 결제금액': r.fields.total ?? null,
      '포인트 차감 전 구매금액': calc?.gross ?? null,
      '비용 인정 결제금액': calc?.paid ?? null,
      '과세 공급가액': r.fields.taxableSupply ?? null,
      면세: r.fields.taxFree ?? null,
      부가세: r.fields.vat ?? null,
      '비용처리 금액': r.expenseAmount ?? null,
      '포인트 사용액': p.pointsUsed ?? null,
      '포인트 적용 방식': p.pointMode ? modeNames[p.pointMode] : '',
      '카드 승인금액': p.cardPaid ?? null,
      '쿠폰 할인금액': p.couponDiscount ?? null,
      보증금: p.deposit ?? null,
      상태: ({unverified:'검증 전',match:'정상',warn:'확인 필요',mismatch:'불일치',confirmed:'검증 완료'})[r.verifyStatus],
    };
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(detail), '결제 상세');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const filename = `영수증_입력목록_${label}.xlsx`;
  return new Response(new Uint8Array(buf), {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="receipts_${encodeURIComponent(label)}.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}

const today = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, '');

async function deptMap(): Promise<Depts> {
  if (!erpEnabled()) return {};
  try {
    return await erpDepts();
  } catch {
    return {};
  }
}

/** GET /api/export?employeeId=&month=YYYY-MM → 입력목록 양식 엑셀 (DB에서 읽음) + 월말 합계 시트 */
export async function GET(req: Request) {
  const denied = denyUnlessAdmin(req);
  if (denied) return denied;
  try {
    const sp = new URL(req.url).searchParams;
    const db = supabaseAdmin();
    let q = db.from('receipts').select(RECEIPT_SELECT).order('paid_at', { ascending: true }).limit(5000);
    const emp = sp.get('employeeId');
    if (emp) q = q.eq('employee_id', emp);
    const month = sp.get('month');
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const [y, m] = month.split('-').map(Number);
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
      q = q.gte('paid_at', `${month}-01`).lt('paid_at', next);
    }
    const [{ data, error }, { data: acc }, depts] = await Promise.all([q, db.from('accounts').select('code,name'), deptMap()]);
    if (error) throw error;
    const names: Names = { account: Object.fromEntries((acc ?? []).map((a: any) => [a.code, a.name])), project: {} };
    const rows = await Promise.all((data ?? []).map((r: any) => toApiRow(r)));
    return book(rows, names, depts, month || today());
  } catch (e) {
    return serverError(e);
  }
}

/** POST /api/export  body: { rows: ReceiptRow[], names, label? } → 화면에 보이는 행 그대로 (임시 데이터·필터 포함) */
export async function POST(req: Request) {
  // 화면에서 받은 행을 양식으로 바꿀 뿐 DB를 읽지 않는다 (목록 조회 단계에서 권한을 검사함)
  try {
    const body = (await req.json().catch(() => null)) as { rows?: ReceiptRow[]; names?: Names; label?: string } | null;
    if (!body || !Array.isArray(body.rows)) return fail('내보낼 내역이 없어요.');
    if (!body.rows.length) return fail('내보낼 내역이 없어요. 월이나 부서를 다시 골라 주세요.');
    if (body.rows.length > 5000) return fail('한 번에 5,000건까지 내보낼 수 있어요.');
    const label = /^[\w가-힣-]{1,40}$/.test(body.label ?? '') ? body.label! : today();
    return book(body.rows, { account: body.names?.account ?? {}, project: body.names?.project ?? {} }, await deptMap(), label);
  } catch (e) {
    return serverError(e);
  }
}
