"""ERP 전표 엑셀(수정 전 시트)을 결제 건 단위로 묶는다."""
import sys, datetime, openpyxl
from collections import defaultdict

VAT, PAYABLE = "부가세대급금", "미지급금원화-법인카드"

REQUIRED = ["전표번호", "전표행번호", "계정과목", "거래처", "거래처사업자번호", "차변금액", "대변금액",
            "관리항목값2", "관리항목값3", "적요", "기표자", "기표자사번", "기표부서"]

class ErpFormatError(ValueError):
    """ERP 전표 엑셀이 아닌 파일. 메시지를 화면에 그대로 보여준다"""

def to_date(v):
    if isinstance(v, datetime.datetime): return v.date().isoformat()
    if isinstance(v, (int, float)) and v > 40000:
        return (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(v))).isoformat()
    if isinstance(v, str) and len(v) >= 10: return v[:10]
    return None

def parse(path, sheet_index=0):
    ws = openpyxl.load_workbook(path, data_only=True).worksheets[sheet_index]
    rows = list(ws.iter_rows(values_only=True)); h = rows[0] if rows else ()
    missing = [c for c in REQUIRED if c not in h]
    if len(missing) == len(REQUIRED):
        raise ErpFormatError("ERP 전표 칸에 올린 파일이 전표 엑셀이 아닙니다. 영수증 파일을 잘못 넣지 않았는지 확인해 주세요.")
    if missing: raise ErpFormatError("ERP 전표 엑셀에 필요한 열이 없습니다: " + ", ".join(missing))
    rec = [dict(zip(h, r)) for r in rows[1:] if r[1]]
    by_v = defaultdict(list)
    for r in rec: by_v[r["전표번호"]].append(r)
    out = {}
    for v, rs in by_v.items():
        rs.sort(key=lambda r: r["전표행번호"]); txs = []; payable = None
        for r in rs:
            acc = r["계정과목"]
            if acc == PAYABLE: payable = r; continue
            if acc == VAT:
                if txs and txs[-1]["vat_row"] is None and txs[-1]["vendor"] == r["거래처"]:
                    t = txs[-1]
                    t.update(vat_row=r["전표행번호"], vat=r["차변금액"] or 0,
                             supply=r["관리항목값2"], date=to_date(r["관리항목값3"]) or t["date"])
                else:
                    txs.append(dict(cost_row=None, vat_row=r["전표행번호"], vendor=r["거래처"], cost=0,
                                    vat=r["차변금액"] or 0, supply=r["관리항목값2"], date=to_date(r["관리항목값3"]),
                                    memo=r["적요"], orphan_vat=True))
                continue
            memo = r["적요"] or ""
            txs.append(dict(cost_row=r["전표행번호"], vat_row=None, vendor=r["거래처"], biz_no=r["거래처사업자번호"],
                            account=acc, sub=r["관리항목값2"], cost=r["차변금액"] or 0, vat=0, supply=None,
                            date=memo[:10] if memo[:4].isdigit() else None, memo=memo,
                            writer=r["기표자"], emp_no=str(r["기표자사번"]), dept=r["기표부서"]))
        for t in txs: t["total"] = (t["cost"] or 0) + (t["vat"] or 0)
        s = sum(t["total"] for t in txs)
        out[v] = dict(txs=txs, payable_total=payable["대변금액"] if payable else None, sum_total=s,
                      payable_row=payable["전표행번호"] if payable else None)
    return out

if __name__ == "__main__":
    d = parse(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 0)
    for v, x in d.items():
        flag = "" if x["payable_total"] == x["sum_total"] else "  <-- 합계 불일치"
        print(v, "결제건", len(x["txs"]), "합계행", x["payable_total"], "건별합", x["sum_total"], flag,
              "| 부가세행 단독", sum(1 for t in x["txs"] if t.get("orphan_vat")))
