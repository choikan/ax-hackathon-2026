"""영수증 묶음 파일(PDF, PPTX, XLSX)에서 판독 단위를 뽑는다.
- text: PDF 텍스트 레이어가 있는 카드 매출전표는 정규식으로 바로 파싱 (AI 불필요)
- image: 나머지는 이미지로 내보내서 VLM에 보냄. 위치(파일, 페이지, 순번)를 근거로 남김
카드번호는 저장하지 않는다."""
import os, re, io, sys, json, zipfile, hashlib
import pymupdf as fitz
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

VOUCHER_RE = re.compile(r"(\d{8}-\d{4})")
MIN_SIDE = 200  # 아이콘, 로고 같은 작은 이미지는 버림

def voucher_of(path):
    m = VOUCHER_RE.search(os.path.basename(path)); return m.group(1) if m else None

def num(s): return int(s.replace(",", "")) if s else None

def parse_bc_text(block):
    """BC카드 매출전표 텍스트 블록 1개 → dict"""
    g = lambda pat: (re.search(pat, block) or [None, None])[1]
    dt = re.search(r"거래일시\s*(\d{4})년\s*(\d{2})월\s*(\d{2})일\s*(\d{2})시\s*(\d{2})분", block)
    return dict(
        pay_date=f"{dt[1]}-{dt[2]}-{dt[3]}" if dt else None,
        pay_time=f"{dt[4]}:{dt[5]}" if dt else None,
        supply=num(g(r"공급가액\s*([\d,]+)원")), vat=num(g(r"부가세\s*([\d,]+)원")),
        service=num(g(r"봉사료\s*([\d,]+)원")), total=num(g(r"총액\s*([\d,]+)원")),
        approval_no=g(r"승인번호\s*(\d+)"),
        vendor=(g(r"가맹점명\s*(.+)") or "").strip(),
        biz_no=g(r"사업자등록번호\s*(\d{10})"),
        address=(g(r"가맹점주소\s*(.+)") or "").strip(),
    )

def from_pdf(path, outdir):
    units, d = [], fitz.open(path)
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
                fn = f"{outdir}/{voucher_of(path)}_p{pno}_{i}.png"; pix.save(fn)
                units.append(dict(kind="image", loc=f"p{pno}-{i}", file=fn, multi=False))
        else:                   # 스캔 1장 또는 벡터 페이지 → 페이지 전체 렌더링, 영수증 여러 장일 수 있음
            fn = f"{outdir}/{voucher_of(path)}_p{pno}.png"; page.get_pixmap(dpi=200).save(fn)
            units.append(dict(kind="image", loc=f"p{pno}", file=fn, multi=True,
                              label=text.strip()[:80] or None))
    return units

def _pictures(shapes):
    """그룹으로 묶인 사진까지 찾는다"""
    for sh in shapes:
        if sh.shape_type == MSO_SHAPE_TYPE.GROUP: yield from _pictures(sh.shapes)
        elif sh.shape_type == MSO_SHAPE_TYPE.PICTURE: yield sh

def from_pptx(path, outdir):
    units, pr = [], Presentation(path)
    for sno, s in enumerate(pr.slides, 1):
        labels = [sh.text_frame.text.strip() for sh in s.shapes if sh.has_text_frame and sh.text_frame.text.strip()]
        pics = list(_pictures(s.shapes))
        pics.sort(key=lambda sh: (round((sh.top or 0) / 5e5), sh.left or 0))  # 위에서 아래, 왼쪽에서 오른쪽
        for i, sh in enumerate(pics, 1):
            ext = sh.image.ext; fn = f"{outdir}/{voucher_of(path)}_s{sno}_{i}.{ext}"
            open(fn, "wb").write(sh.image.blob)
            units.append(dict(kind="image", loc=f"슬라이드{sno}-{i}", file=fn, multi=False,
                              label=" / ".join(labels)[:300] or None))
    return units

def from_xlsx(path, outdir):
    units, z = [], zipfile.ZipFile(path)
    for i, n in enumerate(sorted(x for x in z.namelist() if x.startswith("xl/media/")), 1):
        fn = f"{outdir}/{voucher_of(path)}_x{i}{os.path.splitext(n)[1]}"; open(fn, "wb").write(z.read(n))
        units.append(dict(kind="image", loc=f"이미지{i}", file=fn, multi=True))
    return units

def extract(path, outdir="out/units"):
    os.makedirs(outdir, exist_ok=True)
    f = {".pdf": from_pdf, ".pptx": from_pptx, ".xlsx": from_xlsx}[os.path.splitext(path)[1].lower()]
    units = f(path, outdir)
    for u in units:
        u["voucher"] = voucher_of(path); u["source"] = os.path.basename(path)
        if u.get("file"): u["sha1"] = hashlib.sha1(open(u["file"], "rb").read()).hexdigest()[:12]
    return units

if __name__ == "__main__":
    allu = []
    for p in sys.argv[1:]:
        us = extract(p); allu += us
        t = sum(u["kind"] == "text" for u in us); im = [u for u in us if u["kind"] == "image"]
        print(f"{os.path.basename(p)[:40]:40s} 텍스트 {t:3d}  이미지 {len(im):3d} (여러 장 가능 {sum(u['multi'] for u in im)})")
    json.dump(allu, open("out/units.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
