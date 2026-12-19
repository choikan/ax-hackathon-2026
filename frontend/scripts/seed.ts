/**
 * 계정과목·ERP 전표 엑셀 → Supabase
 *   npx tsx scripts/seed.ts <전표.xlsx> [--dry | --accounts-only]
 * - accounts: '계정과목·세목 및 매핑' 시트 (code = "계정과목" / "계정과목/세목")
 * - erp_vouchers: '수정 전(원본)' 시트만 읽는다. '수정 후' 시트는 절대 쓰지 않는다.
 *   비용행 + 바로 아래 같은 거래처의 부가세대급금 행 = 결제 1건. 미지급금 합계행은 결제로 세지 않는다.
 * - --dry: DB에 쓰지 않고 집계만 출력
 * 같은 엑셀을 다시 넣으면 그 전표번호들의 기존 행을 지우고 새로 넣는다(중복 방지).
 */
import { config } from 'dotenv';
import * as XLSX from 'xlsx';
import { readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';

config({ path: '.env.local' });
config({ path: '.env' });
config({ path: '../.env' });

type Row = Record<string, unknown>;
const file = process.argv[2];
const dry = process.argv.includes('--dry');
const accountsOnly = process.argv.includes('--accounts-only'); // 실데이터 업로드 승인 전에는 이것만
if (!file) {
  console.error('사용법: npx tsx scripts/seed.ts <전표.xlsx> [--dry]');
  process.exit(1);
}

const wb = XLSX.read(readFileSync(file), { cellDates: true });
const findSheet = (re: RegExp) => wb.SheetNames.find((n) => re.test(n));
const origName = findSheet(/수정\s*전|원본/) ?? wb.SheetNames.find((n) => !/수정\s*후/.test(n));
if (!origName || /수정\s*후/.test(origName)) throw new Error('수정 전(원본) 전표 시트를 찾지 못했어요.');
const mapName = findSheet(/계정과목|매핑/);

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const int = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n) : null;
};
const ymd = (v: unknown): string | null => {
  if (v instanceof Date) {
    const d = new Date(v.getTime() - v.getTimezoneOffset() * 60000);
    return d.toISOString().slice(0, 10);
  }
  if (typeof v === 'number' && v > 30000 && v < 60000) {
    return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
  }
  const m = s(v).match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
};

// ---- accounts ----
const accounts: { code: string; name: string; parent_code: string | null }[] = [];
if (mapName) {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[mapName], { header: 1, defval: null });
  let top = '';
  for (const r of rows.slice(1)) {
    const acc = s(r[0]);
    const sub = s(r[1]);
    if (acc) {
      top = acc;
      if (/부가세대급금|미지급금/.test(acc)) {
        top = '';
        continue;
      }
      if (!accounts.find((a) => a.code === acc)) accounts.push({ code: acc, name: acc, parent_code: null });
    }
    if (top && sub) {
      const code = `${top}/${sub}`;
      if (!accounts.find((a) => a.code === code)) accounts.push({ code, name: sub, parent_code: top });
    }
  }
}

// ---- erp_vouchers ----
const raw = XLSX.utils.sheet_to_json<Row>(wb.Sheets[origName], { defval: null });
const lines = raw
  .filter((r) => s(r['전표행번호']))
  .map((r) => {
    const acc = s(r['계정과목']);
    const role = acc === '부가세대급금' ? 'vat' : acc.startsWith('미지급금') ? 'total' : 'expense';
    const clean = { ...r };
    delete clean['관리항목값4']; // 대회 제외 열
    return { r: clean, role, line: s(r['전표행번호']), voucher: s(r['전표번호']), acc, vendor: s(r['거래처']) };
  })
  .sort((a, b) => a.line.localeCompare(b.line));

const vouchers: Row[] = [];
const totals = new Map<string, number | null>();
lines.forEach((l, i) => {
  if (l.role === 'total') totals.set(l.voucher, int(l.r['대변금액']));
  if (l.role !== 'expense') return;
  const n = lines[i + 1];
  const vat = n && n.role === 'vat' && n.voucher === l.voucher && n.vendor === l.vendor ? n : null;
  const expense = int(l.r['차변금액']) ?? 0;
  const vatAmt = vat ? (int(vat.r['차변금액']) ?? 0) : 0;
  const sub = s(l.r['관리항목값2']);
  vouchers.push({
    voucher_no: l.voucher,
    approval_no: null, // ERP 엑셀에 승인번호 열 없음
    biz_no: s(l.r['거래처사업자번호']).replace(/\D/g, '') || null,
    vendor: l.vendor || null,
    paid_at: (vat && ymd(vat.r['관리항목값3'])) || ymd(s(l.r['적요']).slice(0, 10)),
    total: expense + vatAmt,
    taxable_supply: vat ? int(vat.r['관리항목값2']) : null,
    tax_free: null, // ERP에는 면세 금액 열이 없음 (영수증에서만 확인)
    vat: vatAmt,
    account_code: sub ? `${l.acc}/${sub}` : l.acc,
    project_id: s(l.r['코스트센터']) || null,
    raw: {
      expenseLine: l.line,
      vatLine: vat?.line ?? null,
      expenseAmount: expense,
      writerEmpNo: s(l.r['기표자사번']) || null, // 사번은 문자열로 통일
      dept: s(l.r['기표부서']) || null,
      memo: s(l.r['적요']) || null,
      rows: vat ? [l.r, vat.r] : [l.r],
    },
  });
});

// 검산: 전표별 결제 합 = 미지급금 합계행
console.log(`시트: ${origName}`);
console.log(`계정과목 ${accounts.filter((a) => !a.parent_code).length}개, 세부계정 ${accounts.filter((a) => a.parent_code).length}개`);
console.log(`전표행 ${lines.length}개 → 결제 ${vouchers.length}건 (부가세 있는 결제 ${vouchers.filter((v) => (v.raw as Row).vatLine).length}건)`);
for (const [v, t] of totals) {
  const sum = vouchers.filter((x) => x.voucher_no === v).reduce((a, x) => a + (x.total as number), 0);
  console.log(`  ${v}: 합계행 ${t?.toLocaleString()} / 결제합 ${sum.toLocaleString()} ${t === sum ? 'OK' : '차이 있음'}`);
}
if (dry) process.exit(0);

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 를 .env.local 에 넣어 주세요.');
  const db = createClient(url, key, { auth: { persistSession: false } });

  // 계정과목: 상위 먼저
  for (const level of [accounts.filter((a) => !a.parent_code), accounts.filter((a) => a.parent_code)]) {
    if (!level.length) continue;
    const { error } = await db.from('accounts').upsert(level, { onConflict: 'code' });
    if (error) throw error;
  }
  if (accountsOnly) {
    console.log(`계정과목만 적재 완료: ${accounts.length}행 (전표는 넣지 않음)`);
    return;
  }
  const nos = [...new Set(vouchers.map((v) => v.voucher_no as string))];
  const { error: delErr } = await db.from('erp_vouchers').delete().in('voucher_no', nos);
  if (delErr) throw delErr;
  for (let i = 0; i < vouchers.length; i += 200) {
    const { error } = await db.from('erp_vouchers').insert(vouchers.slice(i, i + 200));
    if (error) throw error;
  }
  console.log(`DB 적재 완료: accounts ${accounts.length}행, erp_vouchers ${vouchers.length}행`);
}
main().catch((e) => {
  console.error('적재 실패:', e.message ?? e);
  process.exit(1);
});
