// 검증 엔진(ai/api.py) 호출과 응답 형식. 응답 설명은 ai/CLAUDE.md

/** 엔진 주소. 실제 영수증을 다루므로 기본은 이 노트북에서 실행한 서버다. */
export const ENGINE_URL = (process.env.NEXT_PUBLIC_VERIFY_API_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

export type Verdict = '일치' | '불일치' | '확인 필요';
export type Diff = { item: string; erp?: string | number | null; receipt?: string | number | null; gap?: number; reason?: string };
export type Recommend = { row: string; col: string; from: number | null; to: number | null; text: string };
export type ReceiptData = {
  vendor?: string | null; pay_date?: string | null; total?: number | null; supply?: number | null; vat?: number | null;
  tax_free?: number | null; bag_fee?: number | null; source?: string; loc?: string; file?: string | null;
};
export type TxData = {
  cost_row: string | null; vat_row: string | null; vendor: string | null; date: string | null;
  cost: number; vat: number; supply: number | string | null; total: number;
};
export type Item = { status: Verdict; diffs: Diff[]; recommend: Recommend[]; receipt_data: ReceiptData | null; tx_data: TxData | null };
export type Voucher = { voucher: string | null; items: Item[]; warnings?: string[]; payable_total: number | null; sum_total: number };
export type EngineResult = { summary: Record<Verdict, number>; vouchers: Voucher[] };

export async function engineHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${ENGINE_URL}/api/health`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    const body = await res.json().catch(() => null);
    return res.ok && body?.ok === true;
  } catch {
    return false;
  }
}

export async function runVerify(erp: File, receipts: File[], signal: AbortSignal): Promise<EngineResult> {
  const form = new FormData();
  form.append('erp', erp);
  for (const f of receipts) form.append('receipts', f);
  let res: Response;
  try {
    res = await fetch(`${ENGINE_URL}/api/verify`, { method: 'POST', body: form, signal });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Error('검증 서버에 연결하지 못했어요. 서버가 켜져 있는지 확인해 주세요.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(typeof body?.detail === 'string' ? body.detail : '검증하지 못했어요. 파일을 확인하고 다시 시도해 주세요.');
  return body as EngineResult;
}

/** 영수증 원본 이미지 주소. 글자로 된 매출전표는 이미지가 없다. */
export const imageUrl = (r: ReceiptData | null) => (r?.file ? `${ENGINE_URL}/api/image?path=${encodeURIComponent(r.file)}` : null);
