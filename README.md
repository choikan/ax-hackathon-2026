# AX 해커톤 2026

> 한 줄 소개: (누구의) (어떤 사무 업무)를 AI로 자동화해 (무엇을 얼마나) 줄인다.

- 일시: 2026-12-19(토), 당일 개발·발표·심사
- 과제: 협력 기업의 실제 사무 업무 하나를 자동화하는, 실제로 작동하는 서비스
- 심사에서 가장 중요한 것: **실무에 바로 쓸 수 있는가**

## 팀

| 이름 | GitHub | 역할 | 담당 폴더 |
|---|---|---|---|
| | @choikan | | |
| | | | |
| | | | |
| | | | |

역할 예시: 기획·발표 / 화면 / 서버·연동 / AI·프롬프트·데이터

## 폴더

| 경로 | 내용 |
|---|---|
| `frontend/` | 화면 |
| `backend/` | API, 외부 서비스 연동 |
| `ai/` | 프롬프트, 에이전트, 평가용 예시 |
| `data/` | 공개해도 되는 샘플 데이터만 |
| `docs/plan.md` | 문제 정의, 범위, 할 일 |
| `docs/demo.md` | 발표 흐름, 시연 순서 |

폴더는 첫 파일을 넣을 때 만들면 됩니다.

## 시작하기

```bash
git clone https://github.com/choikan/ax-hackathon-2026.git
cd ax-hackathon-2026
cp .env.example .env   # 값은 팀 채팅 말고 각자 안전하게 공유
```

### 백엔드 (Python + Supabase)

```bash
cd backend
pip install -r requirements.txt
# .env 에 SUPABASE_URL, SUPABASE_SECRET_KEY 입력 (Supabase > Project Settings > API Keys)
python load_erp.py 전표_개발.xlsx --dry   # 전표 파싱만 확인 (DB에 안 씀)
python load_erp.py 전표_개발.xlsx         # DB 적재 (실데이터는 운영진 승인 후)
```

- DB 스키마: `backend/supabase_schema.sql` (SQL Editor에서 한 번 실행)
- 모든 테이블 RLS ON·정책 없음 → 브라우저 키로는 접근 불가, 백엔드 secret 키만 접근
- 카드번호·카드 소유자는 저장하지 않음. 영수증 이미지는 `privacy.blur_regions`로 카드번호 영역을 가린 뒤 비공개 버킷 `receipts`에 업로드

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
