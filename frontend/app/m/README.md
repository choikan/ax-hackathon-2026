# B · 영수증 촬영과 등록

팀의 `feat/infra` 브랜치(e227960) 기준이다. `frontend/app/m`과 `frontend/public/mobile-privacy` 두 폴더를 함께 적용한다. 전자는 모바일 화면과 API 호출을, 후자는 로컬 판독 엔진·한국어/영어 모델·Pretendard와 라이선스를 포함한다. 모바일 모듈만 들어 있는 압축본은 공통 Next.js 프로젝트에 합쳐서 사용한다.

## 실행과 검사

공통 프로젝트의 frontend에서 실행한다. 팀 서버 환경변수와 Supabase 설정은 팀 README를 따른다. 운영진이 승인한 서버·AI만 실제 업무 자료에 사용한다.

```sh
npm ci
node --import tsx --test app/m/tests/mobile.test.ts
npm run dev
```

브라우저에서 `/m/new` 또는 `/m`을 연다. ‘내 사용 내역’은 D가 담당하는 `/w/employee`로 이동한다.

## 개인정보 처리

1. 선택한 사진은 기기 안에서 긴 변 2,000px 이하의 새 JPEG로 바꾼다. 원본 파일과 위치 정보(EXIF)는 보내지 않는다.
2. 사진 자동 가림은 팀 결정으로 쓰지 않는다. 가림이 주소·상호·금액 줄까지 지워 자동 입력과 지역 추출이 되지 않았다. 그래서 **사진에는 카드번호가 남을 수 있다.** 시연과 시험에는 가상 영수증만 쓴다.
3. AI에는 카드번호와 소유자 이름을 읽지 말라고 지시한다. 그래도 섞여 온 값과 사용자가 입력한 카드번호 형식은 `privacy.ts`의 `sensitive()`가 걸러 글자로 저장하지 않는다.
4. `privacy.ts`의 `protect()`와 Tesseract 파일은 되돌릴 때를 위해 남겨 두었고 지금은 호출하지 않는다.

업로드 API 직접 호출, DB 권한, 업로드 후 미등록 사진의 삭제는 서버에서 따로 관리해야 한다.

## API 연결

| 경로 | 요청과 응답 |
|---|---|
| POST /api/upload | file 필드에 새 JPEG를 담는다. path와 hash를 사용하고 duplicate가 true이면 AI 호출 전에 중단한다. |
| POST /api/ocr | imagePath와 imageHash를 보낸다. 404일 때 /api/analyze로 한 번 전환한다. 두 경로 모두 없거나 실패하면 직접 입력한다. |
| GET /api/accounts | code, name, children을 2단으로 선택한다. 하위 계정이 없으면 세부계정 코드 전송을 생략한다. |
| GET /api/lookup/employees | q로 등록 사원과 동반 사원을 검색한다. items의 employeeId를 사용한다. |
| GET /api/lookup/projects | items의 projectId를 사용한다. |
| POST /api/receipts | ReceiptCreate의 최상위에 금액 필드 등 8개 항목과 등록자, 이미지 참조, 계정, 프로젝트, 동반 인원, 지역(regionCity)을 넣는다. 비용처리 금액은 DB 계산 열이다. |

## 휴대폰 확인 항목

- 가상 영수증으로 카메라와 앨범, 재촬영, 사진 교체를 점검한다. 주소가 있는 영수증에서 지역이 채워지고 내역 화면에 보이는지 확인한다.
- 결제금액 8,200원, 과세 공급가액 7,364원, 봉투값 100원, 부가세 736원인 경우 비용처리 금액이 7,464원인지 확인한다.
- 등록 사원과 동반 인원, 계정과 프로젝트를 고르고 최종 확인에서 수정한 뒤 등록한다. 실제 저장은 승인된 서버의 내역 화면과 DB에서 확인한다.

## 정적 파일

Pretendard Variable 1.3.9, Tesseract.js 6.0.1, tesseract.js-core 6.1.2, @tesseract.js-data/kor 및 eng의 4.0.0_best_int 모델을 포함한다. 배포 시 해당 파일들과 라이선스를 함께 유지한다. 실행 중 외부 CDN에 접속할 필요가 없다.
