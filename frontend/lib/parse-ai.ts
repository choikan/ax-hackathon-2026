// AI 응답 → AiResult. 형식이 어긋난 값은 추측하지 않고 버린다.
import type { AiResult, ReceiptFields } from './types';

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && String(v).trim() ? String(v).trim() : undefined;

function amount(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/[,\s원₩]/g, '');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : undefined;
}

function domesticWon(v: unknown, deduction = false) {
  const s = text(v)?.normalize('NFKC').replace(/[\s₩원]/g, '').replace(/−/g, '-');
  if (!s || !/^-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(s)) return undefined;
  const n = Number(s.replace(/,/g, ''));
  const value = deduction ? Math.abs(n) : n;
  return Number.isInteger(value) && value >= 0 && value <= 2147483647 ? value : undefined;
}

function date(v: unknown): string | undefined {
  const m = text(v)?.match(/^(\d{4})[-./년]\s*(\d{1,2})[-./월]\s*(\d{1,2})/);
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : undefined;
}

/** AI가 준 JSON 객체 → AiResult. fields가 없으면 예외 (호출한 쪽에서 1회 재시도) */
export function normalizeAi(raw: unknown): AiResult {
  const json = raw as { fields?: Record<string, unknown>; confidence?: Record<string, unknown> } | null;
  const f = json?.fields;
  if (!f || typeof f !== 'object' || Array.isArray(f)) throw new Error('AI 응답에 fields가 없습니다.');

  const bizNo = text(f.bizNo)?.replace(/\D/g, '');
  const isForeign = f.isForeign === true;
  const points = domesticWon(f.pointsUsed, true);
  const all: Partial<ReceiptFields> = {
    bizNo: bizNo?.length === 10 ? bizNo : undefined,
    vendor: text(f.vendor),
    paidAt: date(f.paidAt),
    approvalNo: text(f.approvalNo)?.replace(/[\s-]/g, ''),
    total: amount(f.total),
    taxableSupply: amount(f.taxableSupply),
    taxFree: amount(f.taxFree),
    vat: isForeign ? 0 : amount(f.vat),
    ...(!isForeign && {
      pointsUsed: points,
      pointMode: points ? (f.pointMode === 'split' || f.pointMode === 'discount' ? f.pointMode : 'review')
        : points == null && (f.pointMode === 'review' || f.pointMode === 'split' || f.pointMode === 'discount' || f.pointsUsed != null) ? 'review' : undefined,
      cardPaid: domesticWon(f.cardPaid),
      couponDiscount: domesticWon(f.couponDiscount, true),
      deposit: domesticWon(f.deposit),
    }),
    address: text(f.address),
    isForeign,
    currency: text(f.currency)?.toUpperCase(),
    items: Array.isArray(f.items)
      ? f.items.flatMap((i: Record<string, unknown> | null) => {
          const name = text(i?.name);
          const amt = amount(i?.amount);
          return name && amt !== undefined ? [{ name, nameKo: text(i?.nameKo), amount: amt }] : [];
        })
      : undefined,
  };
  const fields = Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Partial<ReceiptFields>;
  const confidence = Object.fromEntries(
    Object.entries(json?.confidence ?? {}).filter(([k, v]) => k in fields && typeof v === 'number' && v >= 0 && v <= 1),
  ) as AiResult['confidence'];
  return { fields, confidence };
}

/** 금액과 상호를 둘 다 못 읽었으면 자동 입력 실패로 본다 */
export const isReadable = (r: AiResult) => r.fields.total !== undefined || r.fields.vendor !== undefined;
