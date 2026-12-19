import { sumByPoints } from '@/lib/domestic';
// 화면 표시용 함수 (순수 함수). 금액·날짜 형식, 개인정보 마스킹, 상태 묶기.
import type { ReceiptFields, ReceiptRow } from '@/lib/types';

export const won = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n) ? '-' : n.toLocaleString('ko-KR'));

export function bizNoText(v?: string | null) {
  const d = (v ?? '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}` : v || '-';
}

/** 실명·사번 마스킹 (녹화 영상이 공개 폴더에 올라가므로). 홍길동 → 홍*동, E2024017 → E20****7 */
/** 사원 ID('부서번호:이름' 또는 '부서번호:홍**-코드')에서 이름만. 가릴지는 서버가 정한다 */
export function employeeName(id?: string | null) {
  if (!id) return '-';
  if (id === 'demo-employee') return '데모 사원';
  const m = /^\d+:(.+?)(-[0-9a-f]{8})?$/.exec(id);
  return m ? m[1] : maskName(id);
}
export function maskName(v?: string | null) {
  if (!v) return '-';
  if (v === 'demo-employee') return '데모 사원';
  if (/^[A-Za-z]*\d{4,}$/.test(v)) return v.slice(0, 3) + '*'.repeat(Math.max(1, v.length - 4)) + v.slice(-1);
  if (v.length <= 1) return v;
  if (v.length === 2) return v[0] + '*';
  return v[0] + '*'.repeat(v.length - 2) + v[v.length - 1];
}
/** 카드번호 등 긴 숫자: 앞 4·뒤 4만 */
export const maskCard = (v: string) => v.replace(/\b(\d{4})[- ]?\d{4}[- ]?\d{4}[- ]?(\d{4})\b/g, '$1-****-****-$2');

/** 관리자 검토함 묶음. unverified(아직 검증 안 됨)도 사람이 봐야 하므로 '확인 필요'에 넣는다 */
export type Bucket = 'mismatch' | 'warn' | 'match' | 'confirmed';
export const bucketOf = (s: ReceiptRow['verifyStatus']): Bucket => (s === 'unverified' ? 'warn' : s);

export const STATUS: Record<ReceiptRow['verifyStatus'], { text: string; cls: string }> = {
  unverified: { text: '검증 전', cls: 'ax-badge-neutral' },
  match: { text: '정상', cls: 'ax-badge-success' },
  warn: { text: '확인 필요', cls: 'ax-badge-warning' },
  mismatch: { text: '불일치', cls: 'ax-badge-danger' },
  confirmed: { text: '검증 완료', cls: 'ax-badge-info' },
};

/** 사원 화면용 상태 문구: 내부 판정어(불일치 등) 대신 사원이 할 일을 알려 준다 */
export const EMP_STATUS: Record<ReceiptRow['verifyStatus'], { text: string; cls: string }> = {
  unverified: { text: '재무팀 확인 전', cls: 'ax-badge-neutral' },
  match: { text: '확인 대기', cls: 'ax-badge-neutral' },
  warn: { text: '재무팀 확인 중', cls: 'ax-badge-warning' },
  mismatch: { text: '수정 필요', cls: 'ax-badge-danger' },
  confirmed: { text: '확인 완료', cls: 'ax-badge-success' },
};

/** 영수증 자체 규칙 검산 (스펙 4절). C의 lib/rules.ts가 나오면 그 결과를 우선한다. 실패는 '확인 필요'로 본다 */
export type RuleLine = { label: string; ok: boolean | null; detail: string };
export function ruleChecks(f: Partial<ReceiptFields>): RuleLine[] {
  const has = (n?: number) => typeof n === 'number' && !Number.isNaN(n);
  const out: RuleLine[] = [];
  if (has(f.total) && has(f.taxableSupply) && has(f.vat) && has(f.taxFree)) {
    const sum = (f.taxableSupply ?? 0) + (f.vat ?? 0) + (f.taxFree ?? 0) + (f.deposit ?? 0);
    const by = sumByPoints(sum, f);
    if (sum !== f.total && by === 'ok') out.push({ label: '합계', ok: true, detail: `공급가액 + 부가세 + 면세·보증금 = 포인트 ${won(f.pointsUsed ?? 0)}원 차감 전 금액` });
    else if (by === 'double') out.push({ label: '합계', ok: false, detail: '총액이 이미 포인트를 뺀 금액으로 보여요. 포인트 이중 차감 여부를 확인해 주세요' });
    else out.push({ label: '합계', ok: sum === f.total, detail: sum === f.total ? '공급가액 + 부가세 + 면세·보증금 = 총액' : `공급가액 + 부가세 + 면세·보증금 = ${won(sum)}원, 총액 ${won(f.total)}원과 ${won(Math.abs((f.total ?? 0) - sum))}원 차이` });
  } else out.push({ label: '합계', ok: null, detail: '금액이 비어 있어 계산하지 못했어요' });
  if (f.isForeign) out.push({ label: '부가세 10%', ok: true, detail: '해외 영수증: 부가세 0, 전액 비용처리' });
  else if (has(f.taxableSupply)) {
    const exp = Math.round((f.taxableSupply ?? 0) * 0.1);
    const ok = Math.abs((f.vat ?? 0) - exp) <= 1;
    out.push({ label: '부가세 10%', ok, detail: ok ? `공급가액의 10% (${won(exp)}원)` : `공급가액의 10%는 ${won(exp)}원인데 ${won(f.vat ?? 0)}원이에요` });
  } else out.push({ label: '부가세 10%', ok: null, detail: '공급가액이 비어 있어요' });
  const d = (f.bizNo ?? '').replace(/\D/g, '');
  if (d.length === 10) {
    const w = [1, 3, 7, 1, 3, 7, 1, 3, 5];
    let s = 0;
    for (let i = 0; i < 9; i++) s += Number(d[i]) * w[i];
    s += Math.floor((Number(d[8]) * 5) / 10);
    const ok = (10 - (s % 10)) % 10 === Number(d[9]);
    out.push({ label: '사업자번호', ok, detail: ok ? '체크섬 통과' : '체크섬이 맞지 않아요. 번호를 잘못 읽었을 수 있어요' });
  } else out.push({ label: '사업자번호', ok: d ? false : null, detail: d ? '10자리가 아니에요' : '비어 있어요' });
  return out;
}
