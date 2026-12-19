# 영수증 관리 AI 솔루션 (AX 해커톤 2026 · 세션 1)

영수증 사진 한 장으로 비용 처리부터 ERP 전표 검증까지 끝내는 서비스.

- 사원(모바일): 촬영 → AI가 항목 채움 → 확인·수정 → 등록
- 관리자(웹): AI 분석 결과 검증 → ERP 전표와 비교 → 불일치 색 표시 → 검증 확인

심사 기준(실무 40 · 사용성 40 · 발표 20)에 맞춰 **필수 기능 완성 > 처리 속도(시간·터치 수) > 틀렸을 때 화면** 순서로 만든다.

---

## 1. 기술 구성

| 영역 | 사용 | 비고 |
|---|---|---|
| 앱 | Next.js (App Router) + TypeScript | 모바일(PWA)과 웹을 한 코드로. `/m/*` 모바일, `/w/*` 웹 |
| DB · 파일 | Supabase (Postgres + Storage) | `backend/supabase/schema.sql` 실행 |
| AI | 비전 지원 LLM (팀이 가진 키) | 서버 라우트에서만 호출 |
| 엑셀 | SheetJS (`xlsx`) | 내보내기 + ERP 전표 엑셀 읽기 |
| 배포 | Vercel | 로그인 없이 열려야 함 (제출 조건) |
| 디자인 | `#003B90` 강조, `#EDF1F6` 바탕, 반투명 패널 18px, 버튼 12px (웹 38px / 모바일 52px), Noto Sans KR 또는 Pretendard | 그라데이션·이모지·다크모드·알약형 버튼 금지, 상태 배지만 알약형 |

### 보안 원칙
- Supabase **service role 키와 AI 키는 서버 환경변수에만** 둔다. 브라우저는 Next.js 서버 라우트만 호출한다.
- 모든 테이블 RLS 켬. anon 정책은 만들지 않음 → 브라우저에서 DB 직접 접근 불가.
- 영수증 이미지는 **비공개 버킷** `receipts`, 화면에는 10분짜리 서명 URL로만 표시.
- 이미지 SHA-256 해시를 저장해 같은 영수증 중복 등록 차단.
- 검증 상태 변경은 `audit_logs`에 기록.
- 데모용: 첫 화면에서 역할만 고르고(로그인 없음) 사원은 `demo-employee` 고정. 실서비스라면 Supabase Auth + `auth.uid() = employee_id` RLS 정책을 켠다 (schema.sql에 주석으로 포함).

### 환경변수 (`frontend/.env`, 커밋 금지 · 이름은 `.env.example`에)
```
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
OPENAI_API_KEY= 또는 ANTHROPIC_API_KEY=   # 팀이 쓰는 것 하나
EMPLOYEE_API_URL=     # 제공 API: 사원 검색
PROJECT_API_URL=      # 제공 API: 프로젝트 목록
```

---

## 2. 폴더 구조

레포 템플릿의 폴더를 따른다. 화면과 서버 라우트는 배포를 하나로 만들기 위해 `frontend/`의 Next.js 안에 둔다.

```
frontend/                  Next.js (화면 + 서버 라우트) — 아래 app/, lib/, scripts/는 frontend/ 안
app/
  page.tsx                 첫 화면: 일반 사원 / 관리자 선택
  m/new/page.tsx           [모바일] 촬영 → 자동 입력 → 확인 → 등록
  m/list/page.tsx          [모바일] 내 등록 내역(간단)
  w/employee/page.tsx      [웹] 내 사용 내역 표 + 엑셀
  w/admin/page.tsx         [웹] 전체 영수증 목록 (상태 배지)
  w/admin/[id]/page.tsx    [웹] 상세: 이미지 | AI 값 | 입력 값 | 전표 값 비교, 검증 확인
  api/upload/route.ts      이미지 업로드 + 해시 중복 검사
  api/analyze/route.ts     AI 추출 → JSON
  api/receipts/route.ts    등록 / 조회
  api/verify/[id]/route.ts 규칙 검증 + 전표 비교 실행, 결과 저장
  api/confirm/[id]/route.ts 관리자 검증 확인 (audit 기록)
  api/export/route.ts      엑셀 내보내기
  api/lookup/employees     제공 API 프록시
  api/lookup/projects      제공 API 프록시
lib/
  types.ts                 공통 타입 (아래 3절) — 가장 먼저 합의
  rules.ts                 금액·부가세·사업자번호 규칙 (순수 함수, 테스트 쉬움)
  compare.ts               전표 매칭·비교
  region.ts                주소 → 시 단위 추출
  supabase.ts              서버 전용 클라이언트
  excel.ts                 SheetJS 래퍼
scripts/seed.ts            계정과목·ERP 전표 엑셀 → DB
backend/supabase/schema.sql  DB·RLS·비공개 버킷
ai/prompts/receipt-extract.md  AI 추출 프롬프트 (C 담당)
ai/eval/                   제공 영수증별 정답 JSON (정확도 확인용)
data/                      공개해도 되는 샘플만. 기업 제공 원본은 data/private/ (커밋 안 됨)
```

---

## 3. 공통 타입 (병렬 작업의 계약)

```ts
// lib/types.ts
export type ReceiptFields = {
  bizNo: string;            // 사업자등록번호 10자리, 하이픈 없이
  vendor: string;           // 거래처
  paidAt: string;           // YYYY-MM-DD
  approvalNo: string;       // 승인번호
  total: number;            // 총 결제금액
  taxableSupply: number;    // 과세 물품 공급가액
  taxFree: number;          // 면세 물품가액 및 부가세 제외 금액
  vat: number;              // 부가세
  address?: string;         // 영수증 주소 (지역 추출용)
  isForeign?: boolean;
  currency?: string;        // 해외: USD 등
  items?: { name: string; nameKo?: string; amount: number }[];
};

export type AiResult = {
  fields: Partial<ReceiptFields>;
  confidence: Partial<Record<keyof ReceiptFields, number>>; // 0~1
};

export type CheckStatus = 'ok' | 'mismatch' | 'warn';
export type FieldCheck = {
  field: keyof ReceiptFields | 'expenseAmount' | 'rule:sum' | 'rule:vat' | 'rule:bizNo';
  label: string;            // 화면 표시용 한글
  receipt?: string | number; // 사원 입력 값
  ai?: string | number;      // AI가 읽은 값
  voucher?: string | number; // ERP 전표 값
  status: CheckStatus;
  message?: string;
};
export type VerifyResult = { receiptId: string; checks: FieldCheck[]; overall: CheckStatus };
```

---

## 4. 검증 규칙 (`lib/rules.ts`)

| 규칙 | 판정 |
|---|---|
| 합계 | `total === taxableSupply + vat + taxFree` 아니면 mismatch |
| 부가세 | `abs(vat - round(taxableSupply * 0.1)) <= 1` 아니면 mismatch (원 단위 오차 허용) |
| 사업자번호 | 체크섬: 가중치 `[1,3,7,1,3,7,1,3,5]`, `sum += d[i]*w[i]`, `sum += floor(d[8]*5/10)`, `(10 - sum%10)%10 === d[9]` |
| 비용처리 금액 | `expenseAmount = total - vat` (과세 공급가액과 별도 컬럼으로 관리) |
| 해외 영수증 | 부가세 0, `expenseAmount = total` |
| AI vs 입력 | 같은 항목인데 값이 다르면 warn (사원이 고쳤을 수 있음) |

**AI는 값을 읽기만, 맞고 틀림은 규칙이 판정** → 같은 데이터 넣으면 결과가 항상 같다 (심사 데이터 대비).

## 5. 전표 비교 (`lib/compare.ts`)
1. `approval_no`로 ERP 전표 찾기 → 없으면 `biz_no + paid_at + total`로 찾기 → 그래도 없으면 overall `warn` ("전표 없음")
2. 비교 항목: 사업자번호, 결제일자, 총액, 공급가액, 부가세, 면세, 계정과목, 프로젝트
3. 제공된 "영수증↔엑셀 매핑 기준"대로 컬럼 이름 매핑 (seed 때 정규화)
4. 다르면 `mismatch` → 화면에서 빨간 배지 + 셀 배경 `#FDE6E6`

## 6. AI 추출 (`api/analyze`)
- 입력: Storage 경로 → 서버가 이미지를 읽어 모델에 전송
- 프롬프트 요지: "아래 JSON 스키마로만 답하라. 없는 값은 null. 숫자는 쉼표 없이 정수. 날짜는 YYYY-MM-DD. 해외 영수증이면 isForeign=true, items에 한국어 번역(nameKo) 포함."
- 응답 JSON 파싱 실패 시 1회 재시도 → 실패하면 빈 폼 + "직접 입력해 주세요" (틀렸을 때 화면)
- 모바일에서는 **업로드 직후 바로 호출**해서 사원이 확인만 하게 만든다 (터치 수 최소화)

---

## 7. 화면별 필수 기능 체크리스트

**모바일**
- [ ] 촬영 / 앨범 선택 → 업로드 (`<input type="file" accept="image/*" capture="environment">`)
- [ ] 8개 항목 입력 (AI가 채움, 낮은 신뢰도 항목은 노란 테두리)
- [ ] 비용처리 금액 자동 계산 표시 (공급가액과 별도)
- [ ] 동반 인원: 사원 검색(API) + 외부 인원 직접 입력 + 총 인원 표시
- [ ] 사용 목적: 계정과목 → 세부계정 2단 선택
- [ ] 프로젝트: 목록 선택(API)
- [ ] 확인 화면 → 등록

**웹**
- [ ] 첫 화면 사원 / 관리자 선택
- [ ] 사원: 내 사용 내역 표 + 엑셀 내보내기
- [ ] 관리자: AI 분석 (사업자번호·결제금액·과세/면세·공급가액·부가세 검증)
- [ ] 관리자: 지역 (주소 → 시 단위)
- [ ] 관리자: ERP 전표 비교, 불일치 색 표시
- [ ] 관리자: 검증 확인 버튼 → 상태 `confirmed`

**선택 (필수 끝난 뒤)**: 해외 영수증 번역 (웹)

---

## 8. 역할 분담

| 담당 | 브랜치 | 맡는 일 | 다른 사람에게 넘겨줄 것 |
|---|---|---|---|
| **A · 최수안 (인프라·통합)** | `feat/infra` | Next.js 세팅, Supabase 스키마·버킷·seed(계정과목, ERP 전표 엑셀), Vercel 배포, `lib/types.ts`·`lib/supabase.ts`, `api/upload`, `api/receipts`, 제공 API 프록시, PR 머지·통합 테스트 | 11:30까지 타입·DB·배포 URL |
| **B · 이소민 (모바일)** | `feat/mobile` | `/m/new` 전체 흐름(촬영→자동입력→확인→등록), 동반 인원·계정과목·프로젝트 선택 UI, 터치 수 줄이기 | 등록된 영수증 데이터 |
| **C · 김유진 (팀장, AI·검증)** | `feat/ai` | `api/analyze` 프롬프트·파싱, `lib/rules.ts`, `lib/compare.ts`, `lib/region.ts`, `api/verify`, 제공 영수증 15+5건으로 정확도 확인, 제출 폼 | `VerifyResult` |
| **D · 이자은 (웹·발표)** | `feat/web` | 첫 화면, `/w/employee` 표+엑셀, `/w/admin` 목록·상세 비교 화면(색 표시), 검증 확인, `api/export`, 디자인 가이드 적용, 피그마 발표자료·시연 캡처 | 시연 시나리오 |

- B·D는 11:30 전까지 `lib/types.ts` 기준 **가짜 데이터로 화면 먼저** 만들고, A의 API가 나오면 연결.
- C는 화면 없이 `rules.ts`를 순수 함수로 만들고 제공 영수증으로 바로 테스트.

---

## 9. 시간표 (오늘)

| 시간 | 목표 |
|---|---|
| ~11:30 | A: 레포·DB·배포 완료 / B·C·D: 브랜치에서 가짜 데이터로 시작 |
| ~14:00 | 각자 필수 기능 1차 완성, 1시간마다 `main`에 PR 머지 |
| 14:00 | 점심 |
| **15:00 멘토링 전** | **배포 URL에서 영수증 1건이 처음부터 끝까지 통과** |
| ~16:00 | 지역 추출, 엑셀, 디자인 다듬기, (여유 있으면) 해외 영수증 |
| 16:00~16:20 | 평가용 데이터 넣어 보기 → 수정 → 로그인 없이 열리는지 확인 → 폼 제출 |

## 10. 협업 규칙
- `main`은 항상 배포 가능한 상태. 작업은 브랜치 → PR → A가 머지.
- 커밋 메시지: `feat(mobile): 동반 인원 검색` 처럼 영역 표시.
- `.env*`는 커밋 금지. 키는 팀 단톡으로만 공유하지 말고 Vercel 환경변수에 넣는다.
