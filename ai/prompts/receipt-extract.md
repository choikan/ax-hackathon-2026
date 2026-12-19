# 영수증 추출 프롬프트 (모바일 자동 입력 · C 담당)

지시문과 응답 형식은 `frontend/lib/receipt-prompt.ts`에 있다. 고칠 때는 그 파일만 고친다.
서버 라우트 `POST /api/analyze`가 사진과 함께 보내고, `frontend/lib/parse-ai.ts`가 값을 정리해 `AnalyzeResponse`로 돌려준다.

## 실패 처리
- JSON 파싱 실패 → 같은 요청 1회 재시도
- 그래도 실패 → `ai_status = 'failed'`, 화면에 "영수증을 읽지 못했어요. 직접 입력해 주세요" 표시하고 빈 폼 제공
- 이미지가 아닌 파일, 빈 업로드 → 업로드 단계에서 한국어 안내 후 차단

## 모델
`.env`(배포는 Vercel 환경변수)의 `AI_MODEL`로 바꾼다. 개발용 영수증 사진 10장의 날짜·총액·공급가액·부가세가 모두 맞은 장수:

| 모델 | 맞음 | 평균 시간 |
|---|---|---|
| gpt-4.1-mini | 7/10 | 2.4초 |
| gpt-5.4-mini | 8/10 | 1.6초 |
| **gpt-6-luna (추천)** | 10/10 | 5.5초 |
| gpt-6.1-terra | 10/10 | 7.2초 |

규칙 테스트: `cd frontend && node --test lib/receipt.test.mjs`
