"""의심되면 다시 읽기. 전표와 맞지 않은 영수증만, 선명하게 보정한 사진으로 한 번 더 읽어 첫 판독과 비교한다.
전표 값은 AI에 알려주지 않는다. 알려주면 전표에 맞춰 읽어 실제 오류를 놓칠 수 있다.
- 두 판독이 같으면 판독을 믿는다(흐림 표시 해제)
- 한쪽만 금액 합계가 맞으면 그쪽을 쓴다
- 그 밖에 다르면 conflict를 남기고, match.judge가 '확인 필요'로 낮춘다"""
import os
from extract import put
from PIL import Image, ImageChops, ImageFilter, ImageOps

FIELDS = {"pay_date": "결제일", "total": "결제금액", "supply": "과세 공급가액", "vat": "부가세"}
MONEY = ("total", "supply", "vat", "tax_free", "bag_fee", "service")

def enhance(path):
    """그림자를 지우고 작은 글자를 키운 사진 경로. 색은 유지한다"""
    out = os.path.splitext(path)[0] + "__선명.png"
    if os.path.exists(out): return out
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    k = min(3, 1600 / max(im.size))
    if k > 1: im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    # 주변 밝기로 나눠 그림자를 없앤다. 넓은 흐림은 작게 줄여 계산한다
    gray = im.convert("L"); small = gray.resize((max(1, im.width // 8), max(1, im.height // 8)))
    light = small.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(max(4, min(small.size) / 20))).resize(im.size)
    light = light.point(lambda v: max(v, 60))
    flat = Image.merge("RGB", [_divide(c, light) for c in im.split()])
    return put(out, flat.filter(ImageFilter.UnsharpMask(2, 80, 3)).save)

def _divide(a, b):
    """a / b * 255 (255에서 자름)"""
    import numpy as np
    x = np.asarray(a, dtype=np.float32) * 255 / np.asarray(b, dtype=np.float32)
    return Image.fromarray(x.clip(0, 255).astype("uint8"))

def balanced(r):
    """세부 금액의 합이 총액과 맞는가. 값이 빠져 판단할 수 없으면 None"""
    if any(r.get(k) is None for k in ("total", "supply", "vat")): return None
    rest = r["total"] - sum(r.get(k) or 0 for k in MONEY[1:])
    return rest == 0 or rest == -(r.get("bag_fee") or 0)

def counterpart(r, second):
    """같은 사진의 두 번째 판독에서 같은 영수증을 찾는다. 확실하지 않으면 None"""
    if len(second) == 1: return second[0]
    def point(x):
        s = 3 * bool(r.get("approval_no") and r["approval_no"] == x.get("approval_no"))
        s += 2 * bool(r.get("total") is not None and r["total"] == x.get("total"))
        return s + sum(bool(r.get(k) and r[k] == x.get(k)) for k in ("pay_date", "biz_no", "vendor"))
    ranked = sorted(((point(x), i) for i, x in enumerate(second)), key=lambda t: (-t[0], t[1]))
    if not ranked or ranked[0][0] < 3 or (len(ranked) > 1 and ranked[0][0] == ranked[1][0]): return None
    return second[ranked[0][1]]

def combine(first, again):
    """두 판독을 합친 새 영수증"""
    if again is None or again.get("error"): return first
    if first.get("error"): return dict(first, **again, error=None)
    diff = [k for k in FIELDS if first.get(k) != again.get(k)]
    if not diff: return dict(first, confidence="high", reread="같음")
    if all(k != "pay_date" for k in diff) and balanced(again) and not balanced(first):
        return dict(first, **{k: again.get(k) for k in MONEY}, reread="두 번째 판독 사용")
    if "pay_date" not in diff and balanced(first) and not balanced(again): return dict(first, reread="첫 판독 유지")
    return dict(first, conflict={k: again.get(k) for k in diff}, reread="다름")
