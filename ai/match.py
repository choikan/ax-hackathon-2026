"""같은 전표번호 안에서 영수증과 ERP 결제 건을 짝짓고 판정한다."""
import re, difflib
from recheck import FIELDS

TRANSIT = re.compile(r"택시|모빌리티|티머니|버스|철도|코레일|고속|KTX|SRT|항공")

def norm_vendor(s):
    s = (s or "").lower()
    s = s.replace("씨유", "cu").replace("지에스", "gs").replace("(주)", "").replace("주식회사", "")
    return re.sub(r"[\s()\[\]_\-.,·]", "", s)

def vendor_sim(a, b):
    a, b = norm_vendor(a), norm_vendor(b)
    if not a or not b: return 0.0
    if a in b or b in a: return 1.0
    return difflib.SequenceMatcher(None, a, b).ratio()

def valid_biz_no(s):
    """사업자등록번호 체크섬. 맞으면 숫자 10자리, 아니면 None (잘못 읽은 번호는 근거로 쓰지 않음)"""
    d = re.sub(r"\D", "", str(s or ""))
    if len(d) != 10 or not int(d): return None
    n = [int(c) for c in d]
    t = sum(a * b for a, b in zip(n, (1, 3, 7, 1, 3, 7, 1, 3, 5))) + n[8] * 5 // 10
    return d if (10 - t % 10) % 10 == n[9] else None

def same_vendor(r, t):
    """1.0이면 같은 거래처로 확신. 사업자번호가 같으면 상호 표기가 달라도 같은 곳"""
    b = valid_biz_no(r.get("biz_no"))
    if b and b == valid_biz_no(t.get("biz_no")): return 1.0
    return vendor_sim(r.get("vendor"), t.get("vendor"))

def to_int(v):
    try: return int(round(float(str(v).replace(",", ""))))
    except (TypeError, ValueError): return None

def won(v): return "없음" if v is None else f"{v:,}원"

def year_fixed(r, t):
    """월·일 및 총액이 같은 연도 차이는 매칭 후보로만 사용한다."""
    a, b = r.get("pay_date") or "", t.get("date") or ""
    return len(a) == len(b) == 10 and a[:4] != b[:4] and a[4:] == b[4:] and r.get("total") == t["total"]

def score(r, t):
    """높을수록 같은 거래. 금액 일치가 가장 강한 근거"""
    s = 0.0
    if r.get("total") is not None and r["total"] == t["total"]: s += 3
    elif r.get("total") and t["total"] and abs(r["total"] - t["total"]) <= max(1000, 0.15 * t["total"]): s += 0.5
    if r.get("pay_date") and r["pay_date"] == t.get("date") or year_fixed(r, t): s += 2
    return s + 2 * same_vendor(r, t)

def judge(r, t):
    """(판정, 차이 목록, 수정 권장값). 차이가 있어도 근거가 약하면 '확인 필요'로 낮춘다."""
    total, vat, supply = r.get("total"), r.get("vat"), r.get("supply")
    diffs, notes, rec, unsure = [], [], [], []
    vendor_ok = same_vendor(r, t) >= 0.5
    date_ok = bool(r.get("pay_date")) and r["pay_date"] == t.get("date")
    if year_fixed(r, t):
        unsure.append(dict(item="결제일", erp=t["date"], receipt=r["pay_date"], reason="연도가 다릅니다. 원본에서 결제연도를 확인하세요"))
    tvat, tsup = t["vat"] or 0, to_int(t.get("supply"))

    if total is None:
        return "확인 필요", [dict(item="결제금액", erp=t["total"], receipt=None, reason="영수증 금액 판독 불가")], []

    if not r.get("pay_date"): unsure.append(dict(item="결제일", erp=t.get("date"), receipt=None, reason="영수증 날짜 판독 불가"))
    elif not t.get("date"): unsure.append(dict(item="결제일", erp=None, receipt=r["pay_date"], reason="전표 결제일을 확인할 수 없음"))
    elif not date_ok and not year_fixed(r, t): diffs.append(dict(item="결제일", erp=t["date"], receipt=r["pay_date"]))
    if not r.get("vendor") or not t.get("vendor"):
        unsure.append(dict(item="거래처", erp=t.get("vendor"), receipt=r.get("vendor"), reason="거래처 판독 또는 전표 값이 없음"))
    elif not vendor_ok:
        unsure.append(dict(item="거래처", erp=t["vendor"], receipt=r.get("vendor"), reason="거래처가 다르고 동일 사업자번호 등 연결 근거가 부족합니다"))
    if total != t["total"]:
        diffs.append(dict(item="결제금액", erp=t["total"], receipt=total, gap=t["total"] - total))

    transit = bool(TRANSIT.search(" ".join(str(x or "") for x in (t.get("sub"), t.get("vendor"), r.get("vendor")))))
    if supply is None and vat and abs(vat - total / 11) <= 1:
        supply = total - vat    # 공급가액이 안 찍힌 카드전표. 부가세가 총액의 1/11이면 전액 과세
        notes.append(dict(item="과세 공급가액", receipt=supply, reason="영수증에 없어 총액에서 부가세를 빼 계산함"))
    rb, tb = valid_biz_no(r.get("biz_no")), valid_biz_no(t.get("biz_no"))
    if rb and tb and rb != tb:
        unsure.append(dict(item="사업자번호", erp=tb, receipt=rb, reason="영수증과 전표의 사업자번호가 다릅니다"))
    new_vat = None      # 권장할 부가세. 근거가 없으면 None
    if vat is None:
        unsure.append(dict(item="부가세", erp=tvat if t["vat_row"] else None, receipt=None, reason="영수증에 부가세가 없거나 읽을 수 없음"))
    elif vat > 0 and not t["vat_row"]:
        # 전표가 부가세를 공제받지 않은 건. 간이과세자 등은 영수증에 부가세가 찍혀도 공제 대상이 아니라 오류로 세지 않는다
        notes.append(dict(item="부가세", erp=0, receipt=vat, reason="여객운송은 매입세액 불공제라 전표 부가세 0이 정상" if transit
                          else "전표에서 부가세를 공제하지 않음(참고). 공제 대상 사업자인지 확인하면 좋음"))
    else:
        new_vat = vat
        if vat != tvat: diffs.append(dict(item="부가세", erp=tvat, receipt=vat, gap=tvat - vat))
        if t["vat_row"]:
            new_sup = 0 if vat == 0 else supply
            if new_sup is None:
                unsure.append(dict(item="과세 공급가액", erp=tsup, receipt=None, reason="영수증 과세 공급가액 판독 불가"))
            elif new_sup != tsup:
                # 부가세 0인 영수증은 부가세 차이가 본질이므로 공급가액은 권장값만 남긴다
                if vat > 0: diffs.append(dict(item="과세 공급가액", erp=tsup, receipt=new_sup, gap=(tsup or 0) - new_sup))
                rec.append(dict(row=t["vat_row"], col="관리항목값2", **{"from": tsup}, to=new_sup))
            if vat != tvat: rec.append(dict(row=t["vat_row"], col="차변금액", **{"from": tvat}, to=vat))
    if new_vat is not None and t["cost_row"] and t["cost"] != total - new_vat and (vat == 0 or t["vat_row"]):
        rec.append(dict(row=t["cost_row"], col="차변금액", **{"from": t["cost"]}, to=total - new_vat))

    # 영수증 안의 금액끼리 맞는지. 안 맞으면 잘못 읽었을 수 있다
    solid = False       # 세부 금액의 합이 총액과 맞고 부가세가 공급가액의 10%면 흐려도 제대로 읽은 것으로 본다
    if vat is not None and supply is not None:
        rest = total - supply - vat - sum(r.get(k) or 0 for k in ("tax_free", "bag_fee", "service"))
        if rest and rest == -(r.get("bag_fee") or 0): rest = 0      # 봉투값이 과세·면세 금액에 이미 들어 있는 영수증
        solid = rest == 0 and vat > 0 and abs(vat - supply * 0.1) <= 1
        if 0 < rest <= 500 and rest % 10 == 0:
            notes.append(dict(item="기타 금액", receipt=rest, reason=f"과세·부가세 외 {won(rest)}(봉투값 등으로 추정)"))
        elif -10 < rest < 0:
            notes.append(dict(item="기타 금액", receipt=rest, reason=f"단수할인 {won(-rest)}으로 추정"))
        elif rest:
            unsure.append(dict(item="영수증 합계", receipt=total, reason=f"영수증 세부 금액의 합이 총액과 {won(abs(rest))} 다름. 판독 오류 가능"))
    if r.get("tax_free") is None:
        unsure.append(dict(item="면세 금액", receipt=None, reason="면세 금액을 판독하지 못했습니다"))
    if r.get("conflict"):
        unsure.append(dict(item="판독", reason="두 번 읽은 값이 다름: " + ", ".join(
            f"{FIELDS[k]} {r.get(k)} / {v}" for k, v in r["conflict"].items())))
    if r.get("confidence") == "low" and not solid:
        unsure.append(dict(item="판독", reason="영수증이 흐리거나 잘려 판독 신뢰도가 낮음"))
    if not date_ok and not vendor_ok:
        unsure.append(dict(item="거래 연결", reason="금액만 같아 같은 거래인지 확신하기 어려움"))
    elif t["total"] and abs(total - t["total"]) > 0.5 * t["total"]:
        unsure.append(dict(item="거래 연결", reason="금액 차이가 커서 다른 거래일 수 있음"))

    src = " ".join(x for x in (r.get("source"), r.get("loc")) if x) or "영수증"
    for x in rec: x["text"] = f"전표행 {x['row']} {x['col']}: {won(x['from'])} → {won(x['to'])} (근거: {src})"
    return ("확인 필요" if unsure else "불일치" if diffs else "일치"), diffs + unsure + notes, [] if unsure else rec

def _key(r): return (r.get("approval_no"), r.get("total"))

def match_voucher(receipts, txs, min_score=3.0, unread=0):
    """unread: 이 전표의 파일 중 판독하지 못한 이미지 수 (누락 의심 사유에 함께 적는다)"""
    out, copies, seen = [], {}, {}
    for i, r in enumerate(receipts):        # 같은 승인번호·금액이면 같은 영수증을 두 번 붙인 것
        if not r.get("approval_no") or r.get("error"): continue
        if _key(r) in seen: copies[i] = seen[_key(r)]
        else: seen[_key(r)] = i
    usable = [i for i, r in enumerate(receipts) if i not in copies and not r.get("error")]
    S = {(i, j): score(receipts[i], t) for i in usable for j, t in enumerate(txs)}
    used_r, used_t = {}, {}
    for (i, j), s in sorted(S.items(), key=lambda x: (-x[1], x[0])):
        if s < min_score or i in used_r or j in used_t: continue
        rivals = [k for k in range(len(txs)) if k != j and k not in used_t and abs(S[i, k] - s) < 1e-9]
        used_r[i] = j; used_t[j] = i
        status, diffs, rec = judge(receipts[i], txs[j])
        if rivals and status == "불일치":
            status = "확인 필요"
            rows = ", ".join(str(txs[k]["cost_row"] or txs[k]["vat_row"]) for k in rivals)
            diffs.append(dict(item="거래 연결", reason=f"조건이 같은 전표 후보가 더 있음: {rows}"))
            rec = []
        out.append(dict(receipt=i, tx=j, score=round(s, 2), status=status, diffs=diffs, recommend=rec))

    def add(i, j, item, reason): out.append(dict(receipt=i, tx=j, status="확인 필요", diffs=[dict(item=item, reason=reason)], recommend=[]))
    same = lambda a, b: all(a.get(k) == b.get(k) for k in ("date", "vendor", "total"))
    for j, t in enumerate(txs):
        if j in used_t: continue
        twin = next((k for k in used_t if same(txs[k], t)), None)
        if twin is not None:
            add(None, j, "전표", f"영수증은 한 장인데 전표행 {txs[twin]['cost_row']}와 날짜·거래처·금액이 같음. 전표 중복 또는 영수증 누락 의심")
        else:
            add(None, j, "영수증", "대응 영수증 누락 의심" + (f" (판독하지 못한 이미지 {unread}장 있음)" if unread else ""))
    for i, r in enumerate(receipts):
        if i in used_r: continue
        if r.get("error"): add(i, None, "판독", f"판독 불가: {r['error']}")
        elif i in copies: add(i, None, "중복", f"같은 승인번호의 영수증이 또 있음({receipts[copies[i]].get('loc') or copies[i] + 1}). 영수증 중복 의심")
        else:
            near = [k for k in used_r if r.get("pay_date") and receipts[k].get("pay_date") == r["pay_date"] and same_vendor(r, receipts[k]) >= 0.8]
            twin = next((k for k in near if receipts[k].get("total") == r.get("total")), None)
            if twin is not None and not r.get("approval_no"):
                add(i, None, "중복", f"날짜·거래처·금액이 같은 영수증이 이미 연결됨({receipts[twin].get('loc') or twin + 1}). 같은 거래의 다른 증빙 의심")
            elif near: add(i, None, "전표", f"대응 전표 행 누락 의심. 같은 날 같은 거래처의 영수증({receipts[near[0]].get('loc') or near[0] + 1})이 있어 분할 결제일 수 있음")
            else: add(i, None, "전표", "대응 전표 행 누락 의심")
    return out, sorted({receipts[i]["approval_no"] for i in copies})
