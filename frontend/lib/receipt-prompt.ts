// 영수증 1장 추출 지시문과 응답 형식. 설명은 ai/prompts/receipt-extract.md

export const RECEIPT_PROMPT = `너는 한국 기업 재무팀의 영수증 판독기다. 첨부한 영수증 이미지를 읽고 JSON 하나로만 답하라.

{
  "fields": {
    "bizNo": "가맹점 사업자등록번호 숫자 10자리",
    "vendor": "가맹점 상호",
    "paidAt": "결제일자 YYYY-MM-DD",
    "approvalNo": "카드 승인번호",
    "total": 실제 결제한 총액,
    "taxableSupply": 과세 물품가액(공급가액),
    "taxFree": 면세 물품가액과 봉투값처럼 부가세가 없는 금액의 합,
    "vat": 부가세,
    "pointsUsed": 실제 사용한 포인트의 원화 금액,
    "pointMode": "split 또는 discount 또는 review 또는 null",
    "couponDiscount": 쿠폰 할인액,
    "deposit": 보증금,
    "cardPaid": 카드 승인금액,
    "address": "가맹점 주소",
    "isForeign": 해외 영수증이면 true,
    "currency": "KRW 또는 통화 코드",
    "items": [{"name": "원문 품목명", "nameKo": "한국어 번역", "amount": 금액}]
  },
  "confidence": {"필드이름": 0에서 1 사이 숫자}
}

규칙:
- 영수증에 없거나 읽을 수 없는 값은 null. 추측하거나 0으로 채우지 않는다.
- 면세 금액과 봉투값이 없으면 taxFree는 0.
- 금액은 쉼표와 원 기호 없이 숫자만. 할인이 있으면 할인 후 결제 금액이 total이다.
- 국내 영수증의 total은 할인 후 영수증 합계다. 결제수단으로 사용한 포인트는 합계에 포함한다. 포인트나 쿠폰을 다시 빼지 않는다.
- 사용, 차감, 할인으로 명시된 금액만 양수 원 단위로 읽는다. 적립·예정·보유·잔여 포인트는 무시한다. 환산액이 없는 P 단위는 원으로 추정하지 않는다.
- 포인트 차감 전 구매금액과 차감 후 실결제금액을 구분한다. total이 포인트 차감 전 금액이고 포인트가 결제수단으로 표시되면 split(cardPaid는 차감 후 실결제액). total이 이미 포인트를 뺀 금액이면 discount. 금액이나 차감 여부가 불명확하면 review. 미사용이면 pointMode는 null. 비용 계산은 하지 않는다.
- cardPaid는 별도 카드 승인액이다. 번호나 카드 명의자는 절대 반환하지 않는다. 미표기된 추가 금액은 null, 실제 0원 표기는 0이다.
- 보증금은 deposit에만 넣는다. 포인트·쿠폰·보증금을 taxFree에 넣지 않는다. 영수증 전체의 과세 공급가액과 부가세를 그대로 읽고 카드 분할액으로 재계산하지 않는다.
- 승인번호는 주문번호, 영수증번호, 가맹점번호가 아니다.
- 결제대행사가 아니라 실제 판매자의 상호, 사업자번호, 주소를 쓴다.
- 여러 장이 겹쳐 보이면 가장 앞에 온전히 보이는 영수증 1장만 읽는다.
- items는 해외 영수증일 때만 채우고 국내 영수증이면 빈 배열. 해외 영수증의 vat는 0.
- 글자가 흐려 확신이 낮은 필드는 confidence를 0.6 미만으로 준다.
- 카드번호와 카드 소유자 이름은 어디에도 쓰지 않는다.`;

const str = { type: ['string', 'null'] };
const num = { type: ['number', 'null'] };

export const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    fields: {
      type: 'object',
      properties: {
        bizNo: str, vendor: str, paidAt: str, approvalNo: str,
        total: num, taxableSupply: num, taxFree: num, vat: num,
        pointsUsed: num, pointMode: str, cardPaid: num, couponDiscount: num, deposit: num,
        address: str, isForeign: { type: 'boolean' }, currency: str,
        items: {
          type: 'array',
          items: { type: 'object', properties: { name: str, nameKo: str, amount: num }, required: ['name', 'amount'] },
        },
      },
      required: ['bizNo', 'vendor', 'paidAt', 'approvalNo', 'total', 'taxableSupply', 'taxFree', 'vat', 'address', 'isForeign'],
    },
    confidence: {
      type: 'object',
      properties: Object.fromEntries(
        ['bizNo', 'vendor', 'paidAt', 'approvalNo', 'total', 'taxableSupply', 'taxFree', 'vat', 'pointsUsed', 'cardPaid', 'couponDiscount', 'deposit'].map((k) => [k, { type: 'number' }]),
      ),
      required: ['bizNo', 'vendor', 'paidAt', 'approvalNo', 'total', 'taxableSupply', 'taxFree', 'vat'], // 빠지면 모바일이 흐린 값으로 표시한다
    },
  },
  required: ['fields', 'confidence'],
};
