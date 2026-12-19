"""검증 엔진 API (재무팀 웹, 직원 앱이 호출)
실행: cd ai && uvicorn api:app --reload --port 8000"""
import os, sys, shutil, tempfile, uuid
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
try:  # VERIFY_ALLOWED_ORIGINS 등 루트 .env 값을 ORIGINS 계산 전에 읽는다
    from dotenv import load_dotenv; load_dotenv(os.path.join(ROOT, ".env"))
except ImportError:
    pass
from pipeline import run, OUT  # noqa: E402
from erp_parse import ErpFormatError  # noqa: E402

app = FastAPI(title="영수증 검증 API")
# 브라우저에서 이 엔진을 부를 수 있는 주소. 다른 사이트에서는 못 부른다. 더 필요하면 VERIFY_ALLOWED_ORIGINS(쉼표 구분)
ORIGINS = ["https://ax-hackathon-2026.vercel.app", "http://localhost:3000", "http://127.0.0.1:3000"] + \
    [o.strip() for o in (os.getenv("VERIFY_ALLOWED_ORIGINS") or "").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=ORIGINS, allow_methods=["GET", "POST"], allow_headers=["*"])
MAX_RECEIPTS = 60
UPLOAD = os.path.join(ROOT, "data", "private", "uploads"); os.makedirs(UPLOAD, exist_ok=True)
OK_EXT = {".pdf", ".pptx", ".xlsx"}

def _save(f: UploadFile, folder):
    name = os.path.basename(f.filename or "")
    if os.path.splitext(name)[1].lower() not in OK_EXT | {".png", ".jpg", ".jpeg"}:
        raise HTTPException(400, f"지원하지 않는 파일 형식입니다: {name}")
    path = os.path.join(folder, name)
    with open(path, "wb") as out: shutil.copyfileobj(f.file, out)
    return path

@app.get("/api/health")
def health():
    return {"ok": True, "provider": os.getenv("VLM_PROVIDER") or "compat"}

@app.post("/api/verify")
def verify(erp: UploadFile = File(...), receipts: list[UploadFile] = File(...)):
    """ERP 전표 엑셀 1개 + 영수증 원본 파일 여러 개 → 판정 결과"""
    job = os.path.join(UPLOAD, uuid.uuid4().hex[:8]); os.makedirs(job)
    erp_path = _save(erp, job)
    if not erp_path.endswith(".xlsx"): raise HTTPException(400, "ERP 전표는 엑셀(.xlsx) 파일이어야 합니다")
    if len(receipts) > MAX_RECEIPTS: raise HTTPException(400, f"영수증 파일은 한 번에 {MAX_RECEIPTS}개까지 올릴 수 있습니다")
    files = [_save(f, job) for f in receipts]
    try:
        result = run(erp_path, files, use_vlm=not os.getenv("NO_VLM"))
    except ErpFormatError as e:
        raise HTTPException(400, str(e))
    except Exception as e:
        raise HTTPException(500, f"검증 중 오류가 났습니다: {e}")
    summary = {"일치": 0, "불일치": 0, "확인 필요": 0}
    for v in result:
        for x in v["items"]: summary[x["status"]] = summary.get(x["status"], 0) + 1
    return {"summary": summary, "vouchers": result}

@app.post("/api/ocr")
def ocr(image: UploadFile = File(...)):
    """직원 앱: 영수증 사진 1장 → 자동 채우기 값 (사용자 확인 후 저장)"""
    from vlm import read_image
    tmp = tempfile.mkdtemp(); path = _save(image, tmp)
    try: rs = read_image(path)
    except Exception: rs = []
    finally: shutil.rmtree(tmp, ignore_errors=True)
    if not rs or rs[0].get("error"):
        return {"ok": False, "message": "자동 인식에 실패했습니다. 직접 입력해 주세요.", "receipts": []}
    return {"ok": True, "receipts": rs}

@app.get("/api/image")
def image(path: str):
    """근거 화면용 영수증 원본 이미지. 엔진이 만든 폴더 안의 파일만 허용"""
    real = os.path.realpath(path)
    if not real.startswith(os.path.join(os.path.realpath(OUT), "units") + os.sep) or not os.path.exists(real):
        raise HTTPException(404, "이미지를 찾을 수 없습니다")
    return FileResponse(real)
