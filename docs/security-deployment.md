# 해커톤 보안 패치 · 배포 전 필수 설정

기준 main: ea4e359472dc808659b8ff640833d38137d56f30 (#21, #22 포함).
코드는 기본 잠김(fail closed) 상태다. **현재 공개 배포 설정에 그대로 머지하면 DB/API가 503이 될 수 있으므로 먼저 새 DEMO DB와 환경 변수를 준비한다.**

## 1. 공개 체험 Vercel (로그인 없이 접근)

1. 새 Supabase 프로젝트를 생성한다. 현재 실제/평가용 자료를 넣은 프로젝트를 사용하면 안 된다.
2. 새 DB의 SQL Editor에서 `backend/supabase/schema.sql` → `backend/supabase/demo_seed.sql` → `backend/supabase/confirmed_lock.sql` 순서로 실행한다.
3. Vercel Production 환경 변수:
   - `AX_DATA_MODE=demo`
   - `AX_DEMO_SUPABASE_URL`: 새 DEMO 프로젝트 URL
   - `AX_DEMO_SUPABASE_SERVICE_ROLE_KEY`: 새 DEMO 프로젝트의 서버 전용 키
   - `NEXT_PUBLIC_WEB_MOCK`: 사용 내역 DB 연결 시 설정하지 않거나 0
4. 기존 `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, ERP/AI 키는 공개 프로젝트에서 삭제한다. 키 삭제 후 필요 시 재배포하고 기존 계정/키는 점검한다. 실제 자료가 이미 공개 DB에 있었다면 소유자 권한으로 삭제·접근 기록 점검·키 교체를 검토한다(이 패치가 기존 데이터를 삭제하지 않음).
5. 가상 영수증만 새로 등록한다. 기기 OCR은 사진 원본을 기기에서 처리하며 등록 시 사진 해시만 서버에 보낸다. 공개 검증 페이지는 가상 예시 결과와 엑셀 다운로드만 제공한다. 실제 파일 업로드/AI 검증은 사내 전용 환경에서 진행한다.
6. 공개 체험용 계정 목록 및 프로젝트는 가상 목록이다. 계정과목은 demo_seed.sql로 초기화한다. 가상 출력을 확인 후 실제로 사용하지 않는다.

공개 체험은 누구나 접근 가능하도록 설계되므로 입력한 텍스트나 금액에 개인정보가 없도록 참가자에게 안내한다. 공개 DB에 실제 사람의 명의, 영수증 데이터, ERP 원본 및 API 키를 넣지 않는다. 공개 DB에는 사진 원본을 저장하지 않는다.

## 2. 사내 전용 실제 검증 (팀 노트북)

사내 PC에서만 동작시키고 외부 터널/NAT 포워딩/공개 클라우드에 파이썬 엔진을 올리지 않는다. 실무 전환은 사내 SSO와 세밀한 데이터베이스 권한 정책이 필요하다.

- `AX_DATA_MODE=private`
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`: 사내 사용 승인을 받은 별도 DB (DEMO와 동일 프로젝트 금지)
- 기존 DB에서 `backend/supabase/confirmed_lock.sql`을 적용한다. 이 SQL은 미리 스테이징에서 확인한다. 완료된 내역 수정/삭제 잠금이 의도된 변경이다.
- `AX_PRIVATE_USERS_JSON`: 서버 환경 변수에 계정별 JSON. username은 영문/숫자/점/밑줄/하이픈, password는 직접 생성한 무작위 24자 이상 문자열. 역할 admin 또는 employee. 비밀번호나 키를 Git에 적지 않는다.
  - 관리자 계정 예시 구조: `[{"username":"finance-admin","password":"<직접 생성한 강한 무작위 암호>","role":"admin"}]`
  - 사원 계정은 `"role":"employee","employeeId":"<ERP 검색 결과의 가려진 복합 ID>"` 포함. 서로 다른 계정의 암호는 달라야 한다. 실제 사번이 API에서 제공되지 않으므로 임시 복합 ID 방식이며 회사 SSO 연동 전용 프로토타입이다.
- 기존 ERP 환경변수는 사내에서만 설정한다. 회사의 데이터 처리 승인 범위 확인.
- 모바일 전체 사진 AI가 승인된 경우만 `RECEIPT_FULL_SCAN_AI=1`, `AI_PROVIDER=openai`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL`, `AX_APPROVED_AI_BASE_URL`을 설정. 마지막 두 URL은 동일한 운영진 승인 URL이어야 한다. 아니면 기기 OCR로 진행.
- 일괄 검증: `AX_VERIFY_MODE=private`, `VLM_PROVIDER=compat`, `VLM_MODEL`, `LLM_BASE_URL`, `AX_APPROVED_LLM_BASE_URL`, `LLM_KEY`를 운영진 안내에 맞게 설정. 주소는 승인값과 일치. `NO_VLM=1`은 AI 없는 오프라인 점검 전용.
- 로컬 Basic 인증은 HTTPS 또는 localhost/127.0.0.1에서만 허용. 임시 구현으로 기업 실제 배포 전 SSO, 세션 관리, 암호 해시/회전, 계정 잠금, 분산 요청 제한과 보안 리뷰를 추가할 것.

Python 엔진:
```bash
cd ai
python -m pip install -r requirements.txt
python -m uvicorn api:app --host 127.0.0.1 --port 8000
```
프론트엔드:
```bash
cd frontend
npm ci
npm run dev
```
브라우저에서 http://localhost:3000 접속, Basic 관리자 계정 인증. 공개 링크로 실제 데이터 시연을 하지 않는다. 사내 검증화면은 원본을 볼 수 있으므로 실제 사람 이름/카드번호가 화면에 등장하는 경우 발표 공유 전에 가리고 실제 원본을 공개하지 않는다. 자동 이미지 마스킹이 완벽히 구현된 것은 아니다.

검증 파일 업로드는 원본 1개 최대 64MB, 영수증 파일 최대 40개, 요청 총 220MB. 파이썬 API는 로컬 호스트 및 로컬 프론트엔드 출처만 허용한다. 원본 업로드 임시 디렉터리는 완료 후 삭제하지만 추출 이미지와 판독 캐시는 `data/private/out`에 남는다. 평가 종료 후 승인된 보관 규정에 따라 해당 디렉터리를 정리한다. 캐시/실제 데이터/환경변수를 Git에 추가하지 않는다.

## 3. 통합 검증 순서

- 공개 주소에서 ERP API와 실제 Supabase 키 없이 가상 직원/프로젝트만 열리는지 확인.
- 가상 영수증 촬영 및 자동 인식/직접 입력 → 등록 → 조회/수정 → ERP 엑셀 파일 열기.
- 공개 검증 화면에서 실제 파일 입력이 차단되고 가상 예시가 명확하게 표시되는지 확인.
- 사내 환경에서 미인증 요청 401, 사원 계정의 관리자 API 403, 다른 사원 건 조회/수정/삭제 404 확인.
- 관리자 검증 완료 후 API 수정·삭제 409 및 DB 트리거 동작 확인.
- 사내 LLM으로 실제 평가 데이터 PPTX·PDF·XLSX 원본 처리. 다른 서비스 전송 금지.
- 영수증 파일 통째로 빠진 건도 거래별 확인 필요로 집계되는지 확인.
- 서로 다른 연도/거래처/판독 불가 값을 정상으로 확정하지 않는지 확인.
- 수정 권장·확인 대상 엑셀의 행 번호와 값 확인.

## 4. 변경 범위 및 한계

- AI 단위 테스트와 가상 데이터 테스트에 추가한 규칙을 반영했으나, 새로운 실제 평가 데이터와 사내 LLM 성능은 직접 측정해야 한다. 불확실한 값은 "확인 필요"로 보내므로 기존 개발 데이터의 확인 필요 건수가 증가할 수 있다.
- 사내 모드는 실데이터 접근을 보호하는 해커톤용 Basic 인증 및 역할/소유권 검사다. 모든 DB 쓰기 및 감사 로그를 단일 트랜잭션으로 처리한 것은 아니며 운영 수준의 인증/감사 및 분산 속도 제한은 별도 과제다.
- 사진 마스킹을 완전 자동화하지 않았다. 공개 모드에서는 사진 원본을 보내지 않고 실제 파일 검증을 막으며, 사내 재무팀은 필요한 원본을 조회한다.
- 실제 Supabase DB, 기업 ERP 서버, Vercel 배포 설정, 사내 LLM 키는 변경하거나 호출하지 않았다.
