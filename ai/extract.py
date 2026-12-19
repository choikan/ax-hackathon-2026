"""영수증 묶음 파일(PDF, PPTX, XLSX)에서 판독 단위를 뽑는다.
- text: PDF 텍스트 레이어가 있는 카드 매출전표는 정규식으로 바로 파싱 (AI 불필요)
- image: 나머지는 이미지로 내보내서 VLM에 보냄. 위치(파일, 페이지, 순번)를 근거로 남김
카드번호는 저장하지 않는다."""
import os, re, io, sys, json, uuid, zipfile, hashlib
import pymupdf as fitz
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

VOUCHER_RE = re.compile(r"(\d{8}-\d{4})")
MIN_SIDE = 200  # 아이콘, 로고 같은 작은 이미지는 버림

def voucher_of(path):
    m = VOUCHER_RE.search(os.path.basename(path)); return m.group(1) if m else None

def image_base(path, outdir):
    """뽑아낼 사진 이름의 앞부분. 파일 내용의 해시를 넣어 이름이 비슷한 다른 파일의 사진을 덮어쓰지 않게 한다"""
    with open(path, "rb") as f: h = hashlib.sha1(f.read()).hexdigest()[:10]
    return f"{outdir}/{voucher_of(path) or '번호없음'}_{h}"

def put(fn, write):
    """임시 이름으로 쓰고 바꿔 끼운다. 같은 파일을 동시에 검증해도 쓰다 만 사진을 읽지 않는다"""
    if os.path.exists(fn): return fn        # 이름에 내용 해시가 있어 이미 있으면 같은 사진이다
    tmp = f"{os.path.splitext(fn)[0]}.{uuid.uuid4().hex[:8]}{os.path.splitext(fn)[1]}"; write(tmp)
    try: os.replace(tmp, fn)
    except PermissionError:                 # 윈도우: 다른 요청이 먼저 만들어 읽는 중
        os.remove(tmp)
        if not os.path.exists(fn): raise
    return fn

def put_bytes(fn, data):
    def write(tmp):
        with open(tmp, "wb") as f: f.write(data)
    return put(fn, write)

def num(s): return int(s.replace(",", "")) if s else None

def parse_bc_text(block):
    """BC카드 매출전표 텍스트 블록 1개 → dict"""
    g = lambda pat: (re.search(pat, block) or [None, None])[1]
    dt = re.search(r"거래일시\s*(\d{4})년\s*(\d{2})월\s*(\d{2})일\s*(\d{2})시\s*(\d{2})분", block)
    fields = dict(
        pay_date=f"{dt[1]}-{dt[2]}-{dt[3]}" if dt else None,
        pay_time=f"{dt[4]}:{dt[5]}" if dt else None,
        supply=num(g(r"공급가액\s*([\d,]+)원")), vat=num(g(r"부가세\s*([\d,]+)원")),
        service=num(g(r"봉사료\s*([\d,]+)원")), total=num(g(r"총액\s*([\d,]+)원")),
        approval_no=g(r"승인번호\s*(\d+)"),
        vendor=(g(r"가맹점명\s*(.+)") or "").strip(),
        biz_no=g(r"사업자등록번호\s*(\d{10})"),
        address=(g(r"가맹점주소\s*(.+)") or "").strip(),
    )
    # 텍스트 매출전표에 면세 항목이 없고 금액 구성이 명확할 때만 0으로 추론한다.
    if all(fields.get(k) is not None for k in ("supply", "vat", "service", "total")):
        if fields["supply"] + fields["vat"] + fields["service"] == fields["total"]:
            fields["tax_free"] = 0
    return fields

def from_pdf(path, outdir):
    units, d, base = [], fitz.open(path), image_base(path, outdir)
    for pno, page in enumerate(d, 1):
        text = page.get_text()
        blocks = [b for b in re.split(r"(?=비씨카드 매출전표)", text) if "승인번호" in b]
        if blocks:
            for i, b in enumerate(blocks, 1):
                units.append(dict(kind="text", loc=f"p{pno}-{i}", fields=parse_bc_text(b)))
            continue
        imgs = []
        for x in page.get_images(full=True):
            try:
                pix = fitz.Pixmap(d, x[0])
                if pix.n - pix.alpha >= 4: pix = fitz.Pixmap(fitz.csRGB, pix)
                if min(pix.width, pix.height) >= MIN_SIDE: imgs.append(pix)
            except Exception: pass
        if len(imgs) >= 2:      # 페이지에 영수증 사진이 따로따로 붙어 있음 → 개별 이미지
            for i, pix in enumerate(imgs, 1):
                fn = put(f"{base}_p{pno}_{i}.png", pix.save)
                units.append(dict(kind="image", loc=f"p{pno}-{i}", file=fn, multi=False))
        else:                   # 스캔 1장 또는 벡터 페이지 → 페이지 전체 렌더링, 영수증 여러 장일 수 있음
            fn = put(f"{base}_p{pno}.png", page.get_pixmap(dpi=200).save)
            units.append(dict(kind="image", loc=f"p{pno}", file=fn, multi=True,
                              label=text.strip()[:80] or None))
    return units

def _pictures(shapes):
    """그룹으로 묶인 사진까지 찾는다"""
    for sh in shapes:
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP: yield from _pictures(sh.shapes)
        elif sh.shape_type == MSO_SHAPE_TYPE.PICTURE: yield sh

def from_pptx(path, outdir):
    units, pr, base = [], Presentation(path), image_base(path, outdir)
    for sno, s in enumerate(pr.slides, 1):
        labels = [sh.text_frame.text.strip() for sh in s.shapes if sh.has_text_frame and sh.text_frame.text.strip()]
        pics = list(_pictures(s.shapes))
        pics.sort(key=lambda sh: (round((sh.top or 0) / 5e5), sh.left or 0))  # 위에서 아래, 왼쪽에서 오른쪽
        for i, sh in enumerate(pics, 1):
            fn = put_bytes(f"{base}_s{sno}_{i}.{sh.image.ext}", sh.image.blob)
            units.append(dict(kind="image", loc=f"슬라이드{sno}-{i}", file=fn, multi=False,
                              label=" / ".join(labels)[:300] or None))
    return units

def from_xlsx(path, outdir):
    units, z, base = [], zipfile.ZipFile(path), image_base(path, outdir)
    for i, n in enumerate(sorted(x for x in z.namelist() if x.startswith("xl/media/")), 1):
        fn = put_bytes(f"{base}_x{i}{os.path.splitext(n)[1]}", z.read(n))
        units.append(dict(kind="image", loc=f"이미지{i}", file=fn, multi=True))
    return units

def extract(path, outdir="out/units"):
    os.makedirs(outdir, exist_ok=True)
    f = {".pdf": from_pdf, ".pptx": from_pptx, ".xlsx": from_xlsx}[os.path.splitext(path)[1].lower()]
    units = f(path, outdir)
    for u in units:
        u["voucher"] = voucher_of(path); u["source"] = os.path.basename(path)
        if u.get("file"):
            with open(u["file"], "rb") as image_file:
                u["sha1"] = hashlib.sha1(image_file.read()).hexdigest()[:12]
    return units

if __name__ == "__main__":
    allu = []
    for p in sys.argv[1:]:
        us = extract(p); allu += us
        t = sum(u["kind"] == "text" for u in us); im = [u for u in us if u["kind"] == "image"]
        print(f"{os.path.basename(p)[:40]:40s} 텍스트 {t:3d}  이미지 {len(im):3d} (여러 장 가능 {sum(u['multi'] for u in im)})")
    json.dump(allu, open("out/units.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
