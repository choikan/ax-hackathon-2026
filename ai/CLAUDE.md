# ai/ 작업 안내 (영수증·전표 검증 엔진)

루트 `AGENTS.md` 규칙을 먼저 따른다. 저장소가 공개이므로 실제 전표번호, 거래처, 금액, 직원 이름은 코드·문서·테스트에 적지 않는다.

## 하는 일
ERP 전표 엑셀 1개와 영수증 원본 여러 개(PDF, PPTX, XLSX)를 받아 거래를 연결하고 일치 / 불일치 / 확인 필요로 판정한다.
파일명 대괄호 안의 전표번호(`[YYYYMMDD-NNNN] 영수증.pdf`)가 같은 것끼리만 비교한다.

| 파일 | 역할 |
|---|---|
| `erp_parse.py` | 전표 엑셀 첫 시트 → 결제 건. 비용행 + 바로 다음 부가세대급금 행이 1건, 미지급금 행은 합계라 건수에서 제외 |
| `extract.py` | 영수증 파일 → 텍스트 매출전표(정규식) 또는 이미지 |
| `vlm.py` | AI 호출은 여기 한 곳. 공급자는 `.env`로 전환 |
| `match.py` | 매칭과 판정 규칙 (AI 없이 항상 같은 결과) |
| `pipeline.py` | 전체 실행. AI별 판독 캐시와 결과는 `data/private/out/` |
| `recheck.py` | 일치로 나오지 않은 영수증만 보정한 사진으로 한 번 더 읽어 비교. 끄려면 `NO_RECHECK=1` |
| `api.py` | FastAPI 서버 |
| `evaluate.py` | 개발 전용 채점. '확인 필요'는 탐지로 세지 않는다 |

## 실행
```bash
cd ai
pip install -r requirements.txt
cp ../.env.example ../.env      # 이미 있으면 생략. VLM_PROVIDER와 키 입력
uvicorn api:app --port 8000     # http://localhost:8000/docs
python pipeline.py 전표.xlsx 영수증파일들...
python -m unittest test_match test_recheck test_pipeline test_erp_parse
```
Windows에서는 `PYTHONUTF8=1`을 켠다.

## AI 바꾸기 (`.env`)
| AI | 설정 |
|---|---|
| OpenAI | `VLM_PROVIDER=openai`, `OPENAI_API_KEY` |
| Gemini | `VLM_PROVIDER=gemini`, `GEMINI_API_KEY` |
| 사내 LLM | `VLM_PROVIDER=compat`, `LLM_KEY` (사내 Wi-Fi에서만, 한 번에 1건씩 처리) |

`VLM_MODEL`을 비우면 공급자별 기본 모델을 쓴다.

## API
- `POST /api/verify`: form `erp`(엑셀 1개), `receipts`(파일 여러 개)
```json
{"summary": {"일치": 0, "불일치": 0, "확인 필요": 0},
 "vouchers": [{"voucher": "전표번호", "payable_total": 0, "sum_total": 0, "duplicates": [], "warnings": [],
   "items": [{"status": "불일치", "score": 7.0,
     "diffs": [{"item": "부가세", "erp": 0, "receipt": 0, "gap": 0, "reason": "참고나 확인 사유가 있을 때만"}],
     "recommend": [{"row": "전표행번호", "col": "차변금액", "from": 0, "to": 0, "text": "사람이 읽는 권장 문장"}],
     "receipt_data": {"vendor": "", "pay_date": "", "total": 0, "supply": 0, "vat": 0, "source": "파일명", "loc": "p1-1", "file": "이미지 경로"},
     "tx_data": {"cost_row": "", "vat_row": "", "vendor": "", "date": "", "cost": 0, "vat": 0, "supply": 0, "total": 0}}]}]}
```
  `receipt_data`나 `tx_data`는 대응 자료가 없으면 null
- `POST /api/ocr`: form `image` 1장 → `{"ok": true, "receipts": [...]}`, 실패하면 `ok: false`와 한국어 안내
- `GET /api/image?path=`: `receipt_data.file`의 원본 이미지

필드 이름을 바꾸면 웹·모바일 담당에게 먼저 알린다.

## 판정 기준
- 못 읽은 값은 0으로 채우지 않고 "확인 필요"와 이유를 남긴다
- 부가세 1원 차이도 불일치. 과세 공급가액은 봉투값·면세를 뺀 금액
- 영수증 부가세가 0인데 전표가 나눴으면 불일치
- 전표가 부가세를 공제하지 않은 건(택시, 간이과세자 등)은 정상으로 보고 참고만 남긴다
- 거래처 표기나 사업자번호만 다르면 참고로 표시
- 흐린 영수증이라도 세부 금액의 합이 총액과 맞으면 판독을 믿는다
- 영수증 누락, 전표 누락, 중복, 분할 결제 의심을 구분해 적는다
- 특정 파일명, 가게, 금액에 맞춘 규칙을 넣지 않는다

## 반드시 지킬 것
- 카드번호와 카드 소유자는 읽거나 저장하거나 표시하지 않는다
- 정답 시트(수정 후)는 `evaluate.py` 채점에만 쓴다
- 기업 자료와 결과는 `data/private/`에만, 키는 `.env`에만 둔다
