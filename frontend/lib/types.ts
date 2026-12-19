// 공통 타입 (docs/spec.md 3절) — 병렬 작업의 계약. 바꾸면 팀에 먼저 알린다.

import type { Payment } from './domestic';
export type ReceiptFields = Payment & {
  bizNo: string; // 사업자등록번호 10자리, 하이픈 없이
  vendor: string; // 거래처
  paidAt: string; // YYYY-MM-DD
  approvalNo: string; // 승인번호
  total: number; // 총 결제금액
  taxableSupply: number; // 과세 물품 공급가액
  taxFree: number; // 면세 물품가액 및 부가세 제외 금액
  vat: number; // 부가세
  address?: string; // 영수증 주소 (지역 추출용)
  isForeign?: boolean;
  currency?: string; // 해외: USD 등
  items?: { name: string; nameKo?: string; amount: number }[];
};

export type AiResult = {
  fields: Partial<ReceiptFields>;
  confidence: Partial<Record<keyof ReceiptFields, number>>; // 0~1
};

export type CheckStatus = 'ok' | 'mismatch' | 'warn';
export type FieldCheck = {
  field: keyof ReceiptFields | 'expenseAmount' | 'rule:sum' | 'rule:vat' | 'rule:bizNo';
  label: string; // 화면 표시용 한글
  receipt?: string | number; // 사원 입력 값
  ai?: string | number; // AI가 읽은 값
  voucher?: string | number; // ERP 전표 값
  status: CheckStatus;
  message?: string;
};
export type VerifyResult = { receiptId: string; checks: FieldCheck[]; overall: CheckStatus };

// ---- API 입출력 (A가 제공) ----

export type Companion =
  | { employeeId: string; employeeName: string } // 사원 검색(API)으로 고른 사람
  | { externalName: string }; // 외부 인원 직접 입력

/** POST /api/receipts 요청 본문 */
export type ReceiptCreate = Partial<ReceiptFields> & {
  entryMode?: "manual";
  imagePath?: string; // 직접 입력한 미첨부 건은 서버에서 식별자 생성
  imageHash?: string; // POST /api/upload 응답의 hash
  employeeId?: string; // 데모 기본 'demo-employee'
  accountCode?: string; // 계정과목 code (GET /api/accounts)
  subAccountCode?: string; // 세부계정 code
  projectId?: string;
  regionCity?: string;
  companions?: Companion[];
  aiRaw?: unknown; // AI 원본 응답 (있으면)
};

/** GET /api/receipts 응답의 한 건 */
export type ReceiptRow = {
  id: string;
  employeeId: string;
  imagePath: string;
  imageUrl: string | null; // 10분짜리 서명 URL
  fields: Partial<ReceiptFields>;
  expenseAmount: number | null; // total - vat (DB 계산 컬럼)
  accountCode: string | null;
  subAccountCode: string | null;
  projectId: string | null;
  regionCity: string | null;
  aiStatus: 'pending' | 'done' | 'failed';
  aiSource?: 'mobile' | 'web' | null; // AI 판독값 출처: 휴대폰 자동 입력 / 서버 AI
  verifyStatus: 'unverified' | 'match' | 'mismatch' | 'warn' | 'confirmed';
  companions: Companion[];
  companionCount: number; // 본인 제외 동반 인원 수
  createdAt: string;
};

export type Account = { code: string; name: string; children: { code: string; name: string }[] };
export type EmployeeLookup = { employeeId: string; name: string; dept?: string };
export type ProjectLookup = { projectId: string; name: string };

/** 실패 응답은 항상 이 모양 (한국어 메시지) */
export type ApiError = { error: string };

/** POST /api/analyze 응답. 못 읽으면 ok=false 이고 fields가 비어 있다 (빈 폼 + message 표시) */
export type AnalyzeResponse = AiResult & {
  ok: boolean;
  message?: string;
  reason?: string; // 실패 원인 (설정 점검용. 화면에는 message를 쓴다)
  expenseAmount: number | null; // 비용처리 금액
  regionCity: string | null; // 시 단위 지역
  checks: FieldCheck[]; // 금액 합계, 부가세, 사업자번호 검사
  aiRaw: unknown; // 등록할 때 ReceiptCreate.aiRaw 로 그대로 전달
};
