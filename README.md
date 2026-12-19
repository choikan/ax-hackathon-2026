# AX 해커톤 2026

> 한 줄 소개: 영수증을 쓰는 모든 직원과 재무팀의 **영수증 확인·ERP 전표 대조** 업무를 AI로 자동화해, 사진 한 장으로 비용 처리와 전표 검증까지 끝낸다. (세션 1 · 영수증 관리)
>
> 개발 명세: [`docs/spec.md`](docs/spec.md) · DB: [`backend/supabase/schema.sql`](backend/supabase/schema.sql)

- 일시: 2026-12-19(토), 당일 개발·발표·심사
- 과제: 협력 기업의 실제 사무 업무 하나를 자동화하는, 실제로 작동하는 서비스
- 심사에서 가장 중요한 것: **실무에 바로 쓸 수 있는가**

## 팀

| 이름 | GitHub | 역할 | 담당 폴더 |
|---|---|---|---|
| 최수안 | [choikan](https://github.com/choikan) | A · 인프라·통합: Next.js·Supabase 세팅, DB·seed, 배포, 공통 타입, PR 머지·통합 테스트 | `frontend/lib`, `frontend/app/api/{upload,receipts,lookup}`, `backend/` |
| 이소민 | [somin9690-310](https://github.com/somin9690-310) | B · 모바일: 촬영 → 자동 입력 → 확인 → 등록, 동반 인원·계정과목·프로젝트 선택 | `frontend/app/m` |
| 김유진 (팀장) | [Kimyujin923](https://github.com/Kimyujin923) | C · AI·검증 + 팀장(제출 폼): 추출 프롬프트, 금액·부가세·사업자번호 규칙, 전표 비교, 지역 추출 | `ai/`, `frontend/lib/{rules,compare,region}.ts`, `frontend/app/api/{analyze,verify}` |
| 이자은 | [jaeun2](https://github.com/jaeun2) | D · 웹·발표: 첫 화면, 사원 내역·엑셀, 관리자 비교·검증 확인, 디자인, 발표자료 | `frontend/app/page.tsx`, `frontend/app/w`, `frontend/app/api/{confirm,export}`, `docs/demo.md` |

자세한 분담과 시간표는 [`docs/spec.md`](docs/spec.md) 8·9절.

## 폴더

| 경로 | 내용 |
|---|---|
| `frontend/` | Next.js: 화면 + 서버 라우트 (한 번에 Vercel 배포) |
| `backend/` | Supabase 스키마 (`backend/supabase/schema.sql`) |
| `ai/` | 프롬프트, 에이전트, 평가용 예시 |
| `data/` | 공개해도 되는 샘플 데이터만 |
| `docs/plan.md` | 문제 정의, 범위, 할 일 |
| `docs/spec.md` | 개발 명세: 타입, 검증 규칙, 화면, 역할, 시간표 |
| `docs/demo.md` | 발표 흐름, 시연 순서 |
| `docs/highlights.md` | 핵심 포인트·차별점·UX 결정 이유 (발표용) |

폴더는 첫 파일을 넣을 때 만들면 됩니다.

## 배포

- 서비스 주소: https://ax-hackathon-2026.vercel.app (로그인 없이 열림)
- 상태 확인: https://ax-hackathon-2026.vercel.app/api/health
- 제출물 정리(발표 자료·시연 영상 링크 포함): [`docs/submission.md`](docs/submission.md)
- Vercel: Root Directory `frontend`, main에 머지하면 자동 재배포. 환경변수 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, AI 키

## 시작하기

```bash
git clone https://github.com/choikan/ax-hackathon-2026.git
cd ax-hackathon-2026
cp .env.example .env   # 값은 팀 채팅 말고 각자 안전하게 공유
```

스택: Next.js(TypeScript) + Supabase(Postgres·Storage) + 비전 LLM + SheetJS, 배포 Vercel

```bash
# DB: Supabase SQL Editor에서 backend/supabase/schema.sql 실행
cd frontend
npm install
npm run dev        # http://localhost:3000
```

- 환경변수: 루트 `.env` 또는 `frontend/.env.local`에 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`(secret 키). 로컬에선 루트 `.env`도 자동으로 읽는다.
- 연결 확인: http://localhost:3000/api/health
- seed: `npm run seed -- <전표.xlsx> --dry` (집계만) / `--accounts-only` (계정과목만) / 옵션 없음 (계정과목 + ERP 전표). 실데이터 적재는 운영진 승인 후.

### API (A 제공, 타입은 `frontend/lib/types.ts`)

| 메서드 · 경로 | 하는 일 |
|---|---|
| `POST /api/upload` (form `file`) | 사진 → 비공개 버킷, `{ path, hash, url, duplicate, existingReceiptId }` |
| `POST /api/analyze` (`{ path }`) | 업로드한 사진을 AI로 읽기 → `AnalyzeResponse` (항목, 신뢰도, 비용처리 금액, 지역, 검증 결과). 못 읽으면 `ok: false` + 빈 항목 |
| `POST /api/receipts/:id/analyze` | 관리자 · AI 분석: 등록된 사진을 서버 AI(`AI_*`)로 읽어 `ai_raw`에 저장. 사원 입력값은 그대로, 휴대폰 자동 입력 기록은 `ai_raw.mobile`에 보존. 지역·해외 품목은 비어 있을 때만 채움 |
| `GET /api/receipts?employeeId=&month=YYYY-MM&status=` | 목록 (`ReceiptRow[]`, 사진은 10분 서명 URL) |
| `POST /api/receipts` (`ReceiptCreate`) | 등록 + 동반 인원 + 변경 이력 |
| `GET/PATCH/DELETE /api/receipts/:id` | 조회 / 수정(값이 바뀌면 검증 상태 초기화) / 삭제(사진 포함) |
| `GET /api/accounts` | 계정과목 > 세부계정 2단 목록 |
| `GET /api/lookup/employees?q=` · `/api/lookup/projects?q=` | 해커톤 ERP API(`ERP_API_URL`·`ERP_API_KEY`)의 조직도·프로젝트 검색을 서버에서 조회. 직원은 사번이 없어 `부서번호:이름`이 ID. 설정이 없거나 실패하면 `mock: true` 임시 목록 |
| `GET /api/lookup/depts` | ERP 조직도의 부서번호 → 부서명 (월말 부서별 합계용) |
| `GET/POST /api/export` | 재무팀 '모바일앱입력목록' 양식 열 그대로의 엑셀 + '월말 합계' 시트(개인별·부서별 건수·합계). POST는 화면에 보이는 행 그대로 |
| `GET /api/health` | DB 테이블 행 수·버킷 확인 |
| `GET /api/verify/:id` | 사원 입력 · AI 판독(`ai_raw`) · ERP 전표 대조 → `VerifyResult`(+`voucherNo`). `validation_results`에 저장하고 `verify_status`를 match/warn/mismatch로 바꿈 (검증 확인된 건은 유지). 판정 기준은 `ai/match.py`와 같음: 금액 1원 차이도 불일치, 거래처·사업자번호 차이는 참고 |

### 권한과 환경 분리 (`frontend/lib/guard.ts`)
로그인 없이 접속하는 제출 조건에 맞춰, 환경 변수로 **공개 데모**와 **사내 검증 환경**을 나눈다.

| 환경 | 설정 | 동작 |
|---|---|---|
| 공개 데모 (Vercel) | `ADMIN_CODE`, `REAL_DATA` 비움 | 누구나 사원·관리자 화면 체험. **가상 데이터만** 넣는다 |
| 사내 검증 (노트북·사내망) | `REAL_DATA=1`, `ADMIN_CODE=…`, `AI_BASE_URL`=사내 LLM | 관리자 API는 `/w/login`에서 코드를 넣은 브라우저만 사용. 사내 LLM이 아닌 AI 호출은 서버에서 차단 |

- 관리자 코드가 필요한 API: 전체 목록(`GET /api/receipts`, 사번 없이), `GET/PATCH/DELETE /api/receipts/:id`, `/api/confirm`, `GET /api/export`, `/api/verify/:id`, `/api/receipts/:id/analyze`
- 검증 확인된 건은 수정·삭제를 서버에서 막는다(409). 감사 로그 작성자는 서버가 정한다(`admin`)
- 업로드 분당 30회, AI 읽기 분당 20회, 등록 분당 30회, 로그인 분당 10회 제한 (IP 기준)

### AI 호출 (한곳에 모음: `frontend/lib/ai.ts`)

`visionJson({ prompt, imageBase64, mimeType, schema })` → JSON. 모델 교체는 `.env`만 바꾼다.

| 상황 | `.env` |
|---|---|
| 개발·배포 (지금 쓰는 AI) | `OPENAI_API_KEY` 또는 `ANTHROPIC_API_KEY` (+ 필요하면 `AI_MODEL`) |
| 사내 로컬 LLM 시연 (15시 키 배포 후, 사내 Wi-Fi 노트북에서만) | `AI_PROVIDER=openai`, `AI_BASE_URL=http://192.168.51.238/llm/v1`, `AI_API_KEY=sk-student-...`, `AI_MODEL=qwen3.5:27b` |

사내 LLM은 GPU 1장이라 개발 중에는 쓰지 않고 최종 시연 때만 쓴다.

속도·토큰 절약 장치 (`lib/ai.ts`, 수치는 [docs/ai-performance.md](docs/ai-performance.md)):
- 사진을 긴 변 1600px JPEG로 줄여 보낸다(`AI_IMAGE_MAX_PX`, 사내 LLM은 1280 권장).
- 같은 사진·모델·지시문이면 결과를 메모리 캐시에서 바로 준다(비공개 전체 사진은 캐시 안 함). 시간 초과는 다시 기다리지 않는다.
- 동시 요청은 사내 LLM 2건, 외부 6건씩 줄 세운다(`AI_CONCURRENCY`). 최근 호출 시간·토큰은 `GET /api/ai/stats`.
- 측정: `cd frontend && NODE_OPTIONS=--conditions=react-server npx tsx scripts/ai-bench.ts 사진.jpg ...` (키가 있으면 개선 전후 실제 호출 비교)

### 전표 검증 화면 (`/w/verify`)

ERP 전표 엑셀 1개와 영수증 원본(PDF, PPTX, XLSX) 여러 개를 올려 한 번에 검증한다. 실제 영수증을 외부에 올리지 않도록 검증 엔진은 노트북에서 실행한다.

```bash
# 터미널 1: 검증 엔진 (루트 .env에 VLM_PROVIDER와 키 필요)
cd ai && uvicorn api:app --port 8000
# 터미널 2: 웹
cd frontend && npm run dev     # http://localhost:3000/w/verify
```

- 엔진 주소를 바꾸려면 `frontend/.env.local`에 `NEXT_PUBLIC_VERIFY_API_URL`을 넣는다
- 엔진이 꺼져 있으면(배포 주소 포함) 안내와 지어낸 예시 결과를 보여준다

## 협업 규칙

1. `main`은 항상 시연 가능한 상태로 둔다.
2. 작업은 브랜치에서: `feat/기능`, `fix/버그`, `docs/문서`
3. 자주, 작게 합친다. PR은 한 명만 확인하면 머지.
4. 시작 전에 `git pull origin main`. 같은 파일을 만질 땐 먼저 말하기.
5. 커밋 메시지: `feat: 영수증 업로드 추가`처럼 `종류: 내용`
6. API 키, 기업 실데이터, 개인정보는 절대 커밋하지 않는다.

```bash
git switch -c feat/기능
git add .
git commit -m "feat: 내용"
git push -u origin feat/기능
```
