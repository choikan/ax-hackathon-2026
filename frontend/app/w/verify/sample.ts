// 화면 확인용 예시 결과. 값은 모두 지어냈다.
import type { EngineResult, Item, TxData, ReceiptData } from './engine';

const V = '20990101-0001';
const tx = (n: number, vendor: string, day: string, cost: number, vat: number, supply: number | null): TxData => ({
  cost_row: `${V}-${String(n).padStart(3, '0')}`, vat_row: supply === null ? null : `${V}-${String(n + 1).padStart(3, '0')}`,
  vendor, date: `2099-01-${day}`, cost, vat, supply, total: cost + vat,
});
const rc = (vendor: string, day: string, total: number | null, supply: number | null, vat: number | null, loc: string, extra: ReceiptData = {}): ReceiptData => ({
  vendor, pay_date: `2099-01-${day}`, total, supply, vat, tax_free: 0, bag_fee: 0, source: `[${V}] 영수증.pptx`, loc, file: null, ...extra,
});
const item = (status: Item['status'], t: TxData | null, r: ReceiptData | null, diffs: Item['diffs'] = [], recommend: Item['recommend'] = []): Item => ({ status, tx_data: t, receipt_data: r, diffs, recommend });

const items: Item[] = [
  item('일치', tx(1, '샘플 한식당', '03', 20000, 2000, 20000), rc('샘플 한식당', '03', 22000, 20000, 2000, '슬라이드1-1')),
  item('불일치', tx(3, '샘플 편의점', '04', 5100, 500, 5100), rc('샘플 편의점', '04', 5600, 5000, 500, '슬라이드1-2', { bag_fee: 100 }),
    [{ item: '과세 공급가액', erp: 5100, receipt: 5000, gap: 100 }],
    [{ row: `${V}-004`, col: '관리항목값2', from: 5100, to: 5000, text: `전표행 ${V}-004 관리항목값2: 5,100원 → 5,000원 (근거: 슬라이드1-2)` }]),
  item('불일치', tx(5, '샘플 분식', '05', 8182, 818, 8182), rc('샘플 분식', '05', 9000, 9000, 0, '슬라이드2-1'),
    [{ item: '부가세', erp: 818, receipt: 0, gap: 818 }],
    [
      { row: `${V}-006`, col: '관리항목값2', from: 8182, to: 0, text: `전표행 ${V}-006 관리항목값2: 8,182원 → 0원 (근거: 슬라이드2-1)` },
      { row: `${V}-006`, col: '차변금액', from: 818, to: 0, text: `전표행 ${V}-006 차변금액: 818원 → 0원 (근거: 슬라이드2-1)` },
      { row: `${V}-005`, col: '차변금액', from: 8182, to: 9000, text: `전표행 ${V}-005 차변금액: 8,182원 → 9,000원 (근거: 슬라이드2-1)` },
    ]),
  item('일치', tx(7, '샘플 택시', '05', 7700, 0, null), rc('샘플택시(법인)', '05', 7700, 7000, 700, '슬라이드2-2'),
    [{ item: '부가세', erp: 0, receipt: 700, reason: '여객운송은 매입세액 불공제라 전표 부가세 0이 정상' }]),
  item('확인 필요', tx(8, '샘플 카페', '06', 4546, 454, 4546), rc('샘플 카페', '06', 5000, null, null, '슬라이드2-3'),
    [{ item: '부가세', erp: 454, receipt: null, reason: '영수증에 부가세가 없거나 읽을 수 없음' }]),
  item('확인 필요', tx(10, '샘플 마트', '07', 10000, 1000, 10000), null, [{ item: '영수증', reason: '대응 영수증 누락 의심' }]),
];

export const SAMPLE: EngineResult = {
  summary: { 일치: 2, 불일치: 2, '확인 필요': 2 },
  vouchers: [{ voucher: V, items, warnings: [], payable_total: 60900, sum_total: 60900 }],
};
