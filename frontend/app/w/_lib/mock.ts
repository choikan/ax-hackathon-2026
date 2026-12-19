// 임시 데이터 (화면 개발·시연 보험용). 실제 데이터가 아니며 화면에 "임시 데이터" 띠가 함께 뜬다.
// 거래처·사업자번호·승인번호는 지어낸 값이다. 실데이터를 여기에 넣지 않는다.
import type { FieldCheck, ReceiptRow, VerifyResult } from '@/lib/types';

type Seed = {
  vendor: string; bizNo: string; paidAt: string; approvalNo: string;
  taxableSupply: number; taxFree?: number; city: string; account: string; sub: string; project: string;
  status: ReceiptRow['verifyStatus']; companions?: number; employee?: string;
};

const seeds: Seed[] = [
  { vendor: '샘플 한식당', bizNo: '1234567891', paidAt: '2026-11-03', approvalNo: '30001101', taxableSupply: 54000, city: '서울', account: '811', sub: '81101', project: 'P-24001', status: 'match', companions: 3 },
  { vendor: '샘플 카페', bizNo: '2208162517', paidAt: '2026-11-04', approvalNo: '30001102', taxableSupply: 18000, city: '서울', account: '811', sub: '81102', project: 'P-24001', status: 'match', companions: 1 },
  { vendor: '샘플 주유소', bizNo: '1078155843', paidAt: '2026-11-05', approvalNo: '30001103', taxableSupply: 72727, city: '성남', account: '822', sub: '82201', project: 'P-24002', status: 'match' },
  { vendor: '샘플 마트', bizNo: '1168119948', paidAt: '2026-11-06', approvalNo: '30001104', taxableSupply: 20000, taxFree: 13500, city: '서울', account: '830', sub: '83001', project: 'P-24002', status: 'match' },
  { vendor: '샘플 문구', bizNo: '2118739917', paidAt: '2026-11-07', approvalNo: '30001105', taxableSupply: 9091, city: '서울', account: '830', sub: '83002', project: 'P-24003', status: 'match' },
  { vendor: '샘플 고깃집', bizNo: '1208800767', paidAt: '2026-11-10', approvalNo: '30001106', taxableSupply: 127273, city: '수원', account: '811', sub: '81101', project: 'P-24003', status: 'mismatch', companions: 5 },
  { vendor: '샘플 택시', bizNo: '1048137225', paidAt: '2026-11-11', approvalNo: '30001107', taxableSupply: 13636, city: '서울', account: '822', sub: '82202', project: 'P-24001', status: 'match' },
  { vendor: '샘플 호텔', bizNo: '2148606418', paidAt: '2026-11-12', approvalNo: '30001108', taxableSupply: 136364, city: '부산', account: '812', sub: '81201', project: 'P-24004', status: 'match' },
  { vendor: '샘플 분식', bizNo: '1012345672', paidAt: '2026-11-12', approvalNo: '30001109', taxableSupply: 22727, city: '부산', account: '811', sub: '81101', project: 'P-24004', status: 'warn', companions: 2 },
  { vendor: '샘플 철물점', bizNo: '1138100381', paidAt: '2026-11-13', approvalNo: '30001110', taxableSupply: 45455, city: '인천', account: '830', sub: '83003', project: 'P-24002', status: 'match' },
  { vendor: '샘플 베이커리', bizNo: '1201988224', paidAt: '2026-11-14', approvalNo: '30001111', taxableSupply: 15000, taxFree: 4000, city: '서울', account: '811', sub: '81102', project: 'P-24001', status: 'match', companions: 4 },
  { vendor: '샘플 주차장', bizNo: '1058149573', paidAt: '2026-11-17', approvalNo: '30001112', taxableSupply: 9091, city: '서울', account: '822', sub: '82203', project: 'P-24003', status: 'match' },
  { vendor: '샘플 중식당', bizNo: '1218191826', paidAt: '2026-11-18', approvalNo: '30001113', taxableSupply: 81818, city: '대전', account: '811', sub: '81101', project: 'P-24005', status: 'mismatch', companions: 3 },
  { vendor: '샘플 서점', bizNo: '1018220362', paidAt: '2026-11-19', approvalNo: '30001114', taxableSupply: 0, taxFree: 32000, city: '서울', account: '830', sub: '83004', project: 'P-24005', status: 'match' },
  { vendor: '샘플 편의점', bizNo: '1248100998', paidAt: '2026-11-20', approvalNo: '30001115', taxableSupply: 6364, city: '서울', account: '830', sub: '83001', project: 'P-24001', status: 'warn' },
  { vendor: '샘플 꽃집', bizNo: '2118125672', paidAt: '2026-11-21', approvalNo: '30001116', taxableSupply: 0, taxFree: 50000, city: '서울', account: '813', sub: '81301', project: 'P-24002', status: 'match' },
  { vendor: '샘플 KTX', bizNo: '3148200389', paidAt: '2026-11-24', approvalNo: '30001117', taxableSupply: 54545, city: '대전', account: '822', sub: '82204', project: 'P-24005', status: 'match' },
  { vendor: '샘플 일식당', bizNo: '1078601226', paidAt: '2026-11-25', approvalNo: '30001118', taxableSupply: 100000, city: '서울', account: '811', sub: '81101', project: 'P-24004', status: 'match', companions: 2 },
  { vendor: '샘플 복사집', bizNo: '1168601991', paidAt: '2026-11-26', approvalNo: '30001119', taxableSupply: 27273, city: '성남', account: '830', sub: '83002', project: 'P-24003', status: 'match' },
  { vendor: '샘플 한우집', bizNo: '1338811275', paidAt: '2026-11-27', approvalNo: '30001120', taxableSupply: 181818, city: '서울', account: '811', sub: '81101', project: 'P-24001', status: 'confirmed', companions: 6 },
];

export const MOCK_ACCOUNTS: Record<string, string> = {
  '811': '복리후생비', '81101': '식대', '81102': '간식·음료',
  '812': '여비교통비', '81201': '숙박비',
  '813': '접대비', '81301': '경조사',
  '822': '차량유지비', '82201': '유류비', '82202': '택시비', '82203': '주차비', '82204': '철도·항공',
  '830': '소모품비', '83001': '생활용품', '83002': '사무용품', '83003': '공구·자재', '83004': '도서',
};
export const MOCK_PROJECTS: Record<string, string> = {
  'P-24001': '본사 리모델링', 'P-24002': '판교 사옥 설계', 'P-24003': '수원 물류센터', 'P-24004': '부산 호텔 인테리어', 'P-24005': '대전 연구동',
};

function build(): ReceiptRow[] {
  return seeds.map((s, i) => {
    const taxFree = s.taxFree ?? 0;
    const vat = Math.round(s.taxableSupply * 0.1);
    const total = s.taxableSupply + vat + taxFree;
    const n = s.companions ?? 0;
    return {
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      employeeId: i % 3 === 0 ? 'E2024017' : 'demo-employee',
      imagePath: '', imageUrl: null,
      fields: { bizNo: s.bizNo, vendor: s.vendor, paidAt: s.paidAt, approvalNo: s.approvalNo, total, taxableSupply: s.taxableSupply, taxFree, vat, address: `${s.city}시 샘플로 ${i + 1}` },
      expenseAmount: total - vat,
      accountCode: s.account, subAccountCode: s.sub, projectId: s.project, regionCity: s.city,
      aiStatus: 'done', verifyStatus: s.status,
      companions: Array.from({ length: n }, (_, k) => (k === 0 ? { externalName: '외부 손님' } : { employeeId: `E20240${k}`, employeeName: `동료${k}` })),
      companionCount: n,
      createdAt: `${s.paidAt}T09:00:00+09:00`,
    };
  });
}

let rows: ReceiptRow[] | null = null;
const KEY = 'ax-mock-confirmed';

export function mockRows(): ReceiptRow[] {
  if (!rows) rows = build();
  if (typeof window !== 'undefined') {
    const done: string[] = JSON.parse(sessionStorage.getItem(KEY) || '[]');
    for (const r of rows) if (done.includes(r.id)) r.verifyStatus = 'confirmed';
  }
  return rows;
}

export function mockConfirm(ids: string[]) {
  const done: string[] = JSON.parse(sessionStorage.getItem(KEY) || '[]');
  sessionStorage.setItem(KEY, JSON.stringify([...new Set([...done, ...ids])]));
  for (const r of mockRows()) if (ids.includes(r.id)) r.verifyStatus = 'confirmed';
}

/** 불일치·확인 필요 건의 전표 비교 결과 (C의 VerifyResult 모양) */
export function mockVerify(r: ReceiptRow): VerifyResult {
  const f = r.fields;
  const base = (field: FieldCheck['field'], label: string, v: string | number | undefined, voucher = v): FieldCheck => ({
    field, label, receipt: v, ai: v, voucher, status: voucher === v ? 'ok' : 'mismatch',
  });
  const checks: FieldCheck[] = [
    base('bizNo', '사업자번호', f.bizNo),
    base('paidAt', '결제일자', f.paidAt),
    base('total', '총 결제금액', f.total),
    base('taxableSupply', '과세 공급가액', f.taxableSupply),
    base('vat', '부가세', f.vat),
    base('taxFree', '면세 금액', f.taxFree),
  ];
  if (r.id.endsWith('06')) {
    const c = checks[3];
    c.voucher = (f.taxableSupply ?? 0) * 10; c.status = 'mismatch';
    c.message = '전표 공급가액이 영수증의 10배예요. 전표 입력 때 0을 하나 더 넣은 것으로 보여요.';
  }
  if (r.id.endsWith('13')) {
    const c = checks[1];
    c.voucher = '2026-11-08'; c.status = 'mismatch';
    c.message = '전표 결제일자가 영수증과 10일 달라요. 다른 날 영수증과 바뀌었는지 확인해 주세요.';
  }
  if (r.id.endsWith('09')) {
    const c = checks[2];
    c.ai = (f.total ?? 0) + 900; c.status = 'warn';
    c.message = 'AI가 읽은 금액과 사원이 입력한 금액이 달라요. 사원이 고친 값인지 사진으로 확인해 주세요.';
  }
  const overall = checks.some((c) => c.status === 'mismatch') ? 'mismatch' : checks.some((c) => c.status === 'warn') ? 'warn' : 'ok';
  if (r.id.endsWith('15')) return { receiptId: r.id, checks: checks.map((c) => ({ ...c, voucher: undefined, status: 'ok' as const })), overall: 'warn' };
  return { receiptId: r.id, checks, overall };
}
