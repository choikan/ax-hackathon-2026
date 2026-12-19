"""개발 전용: 정답 시트(수정 후)와 비교해 채점한다. 로직 입력으로는 절대 쓰지 않는다.
'확인 필요'는 탐지로 세지 않고 따로 보여준다. 전부 '확인 필요'로 돌려도 만점이 나오면 안 되기 때문."""
import sys, os, json, openpyxl

COLS = ("관리항목값2", "차변금액")

def main(xlsx, result):
    wb = openpyxl.load_workbook(xlsx, data_only=True)
    a, b = (list(wb.worksheets[i].iter_rows(values_only=True)) for i in (0, 2))
    h = a[0]; fixed = {r[3]: r for r in b[1:]}
    want = {}   # 전표행 → {열: 정답값}
    for r in a[1:]:
        if not r[3] or "미지급금" in str(r[14]): continue
        d = {c: fixed[r[3]][h.index(c)] for c in COLS if str(r[h.index(c)]) != str(fixed[r[3]][h.index(c)])}
        if d: want[r[3]] = d
    res = json.load(open(result, encoding="utf-8"))
    total = dict(건=0, 오류=0, 탐지=0, 권장값일치=0, 놓침=0, 보류=0, 정상=0, 오탐=0, 정상보류=0); lines = []
    for v in res:
        for x in v["items"]:
            t = x.get("tx_data")
            if not t: continue
            exp = {(row, c): val for row in (t["cost_row"], t["vat_row"]) for c, val in want.get(row, {}).items()}
            total["건"] += 1; st = x["status"]; row = t["cost_row"] or t["vat_row"]
            if exp:
                total["오류"] += 1
                got = {(k["row"], k["col"]): k["to"] for k in x.get("recommend", [])}
                if st == "불일치":
                    total["탐지"] += 1
                    if got == exp: total["권장값일치"] += 1
                    else: lines.append(f"  권장값 다름 {row}: 우리 {got} / 정답 {exp}")
                elif st == "일치": total["놓침"] += 1; lines.append(f"  놓침 {row}: 정답 {exp}")
                else: total["보류"] += 1
            else:
                total["정상"] += 1
                if st == "불일치": total["오탐"] += 1; lines.append(f"  오탐 {row}: {x['diffs']}")
                elif st == "확인 필요": total["정상보류"] += 1
    print("결제 {건}건 | 오류 {오류}건: 탐지 {탐지}(권장값까지 일치 {권장값일치}), 놓침 {놓침}, 확인 필요 {보류} | 정상 {정상}건: 오탐 {오탐}, 확인 필요 {정상보류}".format(**total))
    print("\n".join(lines))

if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "..", "data", "private", "out", "result.json"))
