"""ERP 전표 엑셀 → Supabase erp_rows, erp_txns 적재.
'수정 후' 시트는 절대 읽지 않는다. 첫 시트(수정 전 원본)만 사용."""
import datetime, sys
import openpyxl

def norm_date(v):
    if v is None or v == "": return None
    if isinstance(v, datetime.datetime): return v.date().isoformat()
    if isinstance(v, datetime.date): return v.isoformat()
    if isinstance(v, (int, float)) and 30000 < v < 60000:
        return (datetime.date(1899, 12, 30) + datetime.timedelta(days=int(v))).isoformat()
    s = str(v).strip()
    return s[:10] if len(s) >= 10 and s[4] == "-" else None

def to_int(v):
    if v in (None, ""): return None
    try: return int(round(float(str(v).replace(",", ""))))
    except ValueError: return None

def role_of(account: str) -> str:
    if account == "부가세대급금": return "vat"
    if account and account.startswith("미지급금"): return "total"
    return "expense"

def parse(xlsx_path: str):
    """엑셀 → (rows, txns). DB와 무관한 순수 함수라 단독 테스트 가능."""
    wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
    it = wb.worksheets[0].iter_rows(values_only=True)
    hdr = [str(h).strip() if h else "" for h in next(it)]
    ix = {h: i for i, h in enumerate(hdr)}
    rows = []
    for r in it:
        if not r or not r[ix["전표행번호"]]: continue
        g = lambda c: r[ix[c]] if c in ix else None
        raw = {h: (v.isoformat() if isinstance(v, (datetime.date, datetime.datetime)) else v)
               for h, v in zip(hdr, r) if h and h != "관리항목값4"}
        rows.append(dict(
            line_no=str(g("전표행번호")), voucher_no=str(g("전표번호")),
            role=role_of(g("계정과목") or ""), account=g("계정과목"),
            mgmt2=None if g("관리항목값2") is None else str(g("관리항목값2")),
            debit=to_int(g("차변금액")), credit=to_int(g("대변금액")),
            memo=g("적요"), vendor=g("거래처"), vendor_biz_no=g("거래처사업자번호"),
            mgmt3_date=norm_date(g("관리항목값3")),
            writer_emp_no=None if g("기표자사번") is None else str(g("기표자사번")).strip(),
            dept=g("기표부서"), raw=raw))
    rows.sort(key=lambda r: r["line_no"])
    txns = []
    for i, r in enumerate(rows):
        if r["role"] != "expense": continue
        nxt = rows[i + 1] if i + 1 < len(rows) else None
        vat = nxt if (nxt and nxt["role"] == "vat" and nxt["voucher_no"] == r["voucher_no"]
                      and nxt["vendor"] == r["vendor"]) else None
        memo = r["memo"] or ""
        exp_amt = r["debit"] or 0
        vat_amt = (vat["debit"] or 0) if vat else 0
        txns.append(dict(
            voucher_no=r["voucher_no"], expense_line=r["line_no"],
            vat_line=vat["line_no"] if vat else None,
            paid_on=(vat and vat["mgmt3_date"]) or norm_date(memo[:10]),
            vendor=r["vendor"], vendor_biz_no=r["vendor_biz_no"],
            expense_amt=exp_amt, vat_amt=vat_amt if vat else None,
            taxable_supply=to_int(vat["mgmt2"]) if vat else None,
            total_amt=exp_amt + vat_amt))
    return rows, txns

def load(xlsx_path: str, label: str) -> dict:
    from db import sb, insert_rows
    rows, txns = parse(xlsx_path)
    set_id = sb().table("verify_sets").insert({"label": label}).execute().data[0]["id"]
    insert_rows("erp_rows", [dict(r, set_id=set_id) for r in rows])
    insert_rows("erp_txns", [dict(t, set_id=set_id) for t in txns])
    return {"set_id": set_id, "rows": len(rows), "txns": len(txns)}

if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[2] == "--dry":
        rows, txns = parse(sys.argv[1])
        tot = {}
        for r in rows:
            if r["role"] == "total": tot[r["voucher_no"]] = r["credit"]
        s = {}
        for t in txns: s[t["voucher_no"]] = s.get(t["voucher_no"], 0) + t["total_amt"]
        print(len(rows), "rows,", len(txns), "txns,", sum(1 for t in txns if t["vat_line"]), "with VAT")
        for v in sorted(tot): print(v, "합계행", tot[v], "거래합", s.get(v), "OK" if tot[v] == s.get(v) else "DIFF")
    else:
        print(load(sys.argv[1], sys.argv[1]))
