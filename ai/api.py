"""사내 로컬 검증 엔진. uvicorn api:app --host 127.0.0.1 --port 8000."""
import os
import sys
import tempfile
from urllib.parse import urlsplit

from fastapi import FastAPI, UploadFile, File, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from pipeline import run, OUT  # noqa: E402
from erp_parse import ErpFormatError  # noqa: E402
from vlm import approved_provider  # noqa: E402

app = FastAPI(title="영수증 검증 API")
ORIGINS = {"http://localhost:3000", "http://127.0.0.1:3000"}
app.add_middleware(CORSMiddleware, allow_origins=sorted(ORIGINS), allow_methods=["GET", "POST"], allow_headers=["Content-Type"])
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
UPLOAD = os.path.join(ROOT, "data", "private", "uploads")
os.makedirs(UPLOAD, exist_ok=True)
OK_EXT = {".pdf", ".pptx", ".xlsx"}
MAX_FILE = 64 * 1024 * 1024
MAX_BODY = 220 * 1024 * 1024
MAX_RECEIPTS = 40

def mode():
    return os.getenv("AX_VERIFY_MODE", "locked")

@app.middleware("http")
async def guard(request: Request, call_next):
    origin = request.headers.get("origin")
    ref = urlsplit(request.headers.get("referer", ""))
    ref_origin = f"{ref.scheme}://{ref.netloc}" if ref.netloc else None
    if origin and origin not in ORIGINS:
        return JSONResponse({"detail": "허용되지 않은 웹 출처입니다."}, 403)
    if ref_origin and ref_origin not in ORIGINS:
        return JSONResponse({"detail": "허용되지 않은 웹 출처입니다."}, 403)
    if request.headers.get("sec-fetch-site") == "cross-site" and not (origin in ORIGINS or ref_origin in ORIGINS):
        return JSONResponse({"detail": "외부 사이트에서는 검증 엔진에 접근할 수 없습니다."}, 403)
    if mode() not in ("private", "demo"):
        return JSONResponse({"detail": "사내 검증 환경 또는 가상 데이터 환경을 설정해 주세요."}, 503)
    if request.method == "POST":
        length = request.headers.get("content-length")
        if not length or not length.isdigit():
            return JSONResponse({"detail": "요청 크기를 확인할 수 없습니다."}, 411)
        if int(length) > MAX_BODY:
            return JSONResponse({"detail": "한 번에 220MB 이하로 업로드해 주세요."}, 413)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response

def _save(f: UploadFile, folder, allowed: set):
    name = os.path.basename((f.filename or "").replace("\\", "/"))
    ext = os.path.splitext(name)[1].lower()
    if not name or ext not in allowed:
        raise HTTPException(400, "지원하지 않는 파일 형식입니다.")
    path = os.path.join(folder, name)
    if os.path.exists(path):
        raise HTTPException(400, "같은 이름의 파일이 있습니다. 이름을 구분해 주세요.")
    count = 0
    with open(path, "wb") as out:
        while chunk := f.file.read(1024 * 1024):
            count += len(chunk)
            if count > MAX_FILE:
                raise HTTPException(413, "영수증 파일은 각각 64MB 이하여야 합니다.")
            out.write(chunk)
    if not count:
        raise HTTPException(400, "빈 파일은 검증할 수 없습니다.")
    return path

RECEIPT_FIELDS = ("vendor", "biz_no", "pay_date", "total", "supply", "vat", "tax_free", "bag_fee", "service", "source", "loc", "confidence")
ERP_FIELDS = ("cost_row", "vat_row", "vendor", "date", "cost", "vat", "supply", "total", "biz_no")

def public_result(result, private_image=False):
    """기표자·사번·부서·적요·AI 임의 응답과 절대 파일 경로를 HTTP 응답에서 제외한다."""
    for v in result:
        for x in v["items"]:
            r, t = x.get("receipt_data"), x.get("tx_data")
            if r is not None:
                x["receipt_data"] = {k: r[k] for k in RECEIPT_FIELDS if k in r}
                if private_image and r.get("file"):
                    x["receipt_data"]["file"] = os.path.basename(r["file"])
            if t is not None:
                x["tx_data"] = {k: t[k] for k in ERP_FIELDS if k in t}
        # 승인번호는 중복 판단에만 쓰고 응답에는 목록을 보내지 않는다.
        v.pop("duplicates", None)
    return result

@app.get("/api/health")
def health():
    ok = bool(os.getenv("NO_VLM") == "1" or approved_provider())
    return JSONResponse({"ok": ok, "provider": "approved" if approved_provider() else "offline"}, status_code=200 if ok else 503)

@app.post("/api/verify")
def verify(erp: UploadFile = File(...), receipts: list[UploadFile] = File(...)):
    if not receipts or len(receipts) > MAX_RECEIPTS:
        raise HTTPException(400, "영수증 원본 파일은 한 번에 1~40개만 올려 주세요.")
    use_vlm = os.getenv("NO_VLM") != "1"
    if use_vlm and not approved_provider():
        raise HTTPException(403, "승인된 AI 환경을 설정해 주세요. 실제 자료는 외부 AI로 보내지 않습니다.")
    try:
        with tempfile.TemporaryDirectory(dir=UPLOAD) as job:
            erp_path = _save(erp, job, {".xlsx"})
            files = [_save(f, job, OK_EXT) for f in receipts]
            result = run(erp_path, files, use_vlm=use_vlm)
    except HTTPException:
        raise
    except ErpFormatError as e:
        raise HTTPException(400, str(e))
    except Exception:
        raise HTTPException(500, "검증 중 오류가 발생했습니다. 파일 형식과 AI 연결을 확인해 주세요.")
    summary = {"일치": 0, "불일치": 0, "확인 필요": 0}
    for v in result:
        for x in v["items"]:
            summary[x["status"]] = summary.get(x["status"], 0) + 1
    return {"summary": summary, "vouchers": public_result(result, private_image=mode() == "private")}

@app.post("/api/ocr")
def ocr(image: UploadFile = File(...)):
    if not approved_provider():
        raise HTTPException(403, "승인된 AI 환경이 필요합니다.")
    from vlm import read_image
    with tempfile.TemporaryDirectory(dir=UPLOAD) as tmp:
        path = _save(image, tmp, {".png", ".jpg", ".jpeg"})
        try:
            rs = read_image(path)
        except Exception:
            rs = []
    if not rs or rs[0].get("error"):
        return {"ok": False, "message": "자동 인식에 실패했습니다. 직접 입력해 주세요.", "receipts": []}
    return {"ok": True, "receipts": [{k: r[k] for k in RECEIPT_FIELDS if k in r} for r in rs]}

@app.get("/api/image")
def image(path: str):
    if mode() != "private" or os.path.basename(path) != path:
        raise HTTPException(404, "이미지를 찾을 수 없습니다")
    folder = os.path.realpath(os.path.join(OUT, "units"))
    real = os.path.realpath(os.path.join(folder, path))
    if not real.startswith(folder + os.sep) or not os.path.isfile(real):
        raise HTTPException(404, "이미지를 찾을 수 없습니다")
    return FileResponse(real, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
