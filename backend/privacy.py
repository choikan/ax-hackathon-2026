"""개인정보 보호 유틸: 카드번호 가림, 이름·사번 마스킹."""
import re
from PIL import Image, ImageFilter

CARD_RE = re.compile(r"\b(?:\d[ -]?){12,19}\b|\d{4}[-* ]\d{2,4}[*\d]{0,4}[-* ][*\d]{4}[-* ]?[*\d]{0,4}")

def strip_card_numbers(text: str) -> str:
    """AI 응답 등 텍스트에 섞여 들어온 카드번호 형태를 제거한다 (안전망)."""
    return CARD_RE.sub("[카드정보 제외]", text or "")

def blur_regions(src_path: str, dst_path: str, boxes) -> None:
    """boxes: [(x0,y0,x1,y1)] 비율(0~1) 좌표. 카드번호 영역을 강하게 흐린 뒤 저장한다.
    원본은 저장하지 않고 이 결과만 저장·표시한다."""
    im = Image.open(src_path).convert("RGB")
    W, H = im.size
    for x0, y0, x1, y1 in boxes or []:
        pad = 0.01
        box = (max(0, int((x0 - pad) * W)), max(0, int((y0 - pad) * H)),
               min(W, int((x1 + pad) * W)), min(H, int((y1 + pad) * H)))
        if box[2] <= box[0] or box[3] <= box[1]:
            continue
        region = im.crop(box).filter(ImageFilter.GaussianBlur(radius=18))
        im.paste(region, box)
    im.save(dst_path, quality=85)

def mask_name(name: str) -> str:
    if not name: return name
    if len(name) <= 2: return name[0] + "*"
    return name[0] + "*" * (len(name) - 2) + name[-1]

def mask_emp_no(emp_no) -> str:
    s = str(emp_no or "")
    return s[:3] + "*" * max(0, len(s) - 3)

# 비전 모델 추출 스키마 — 카드번호·소유자 필드는 의도적으로 없음.
# card_number_boxes 는 가림 처리용 위치만 받는다(값은 받지 않음).
RECEIPT_FIELDS = [
    "bbox", "paid_on", "vendor", "biz_no", "approval_no", "address_city",
    "total_amt", "taxable_supply", "tax_free_amt", "vat", "other_amounts",
    "unreadable_fields", "confidence", "card_number_boxes",
]
