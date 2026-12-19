"""실행: python -m unittest test_erp_parse (ai 폴더에서). 값은 모두 지어낸 테스트용"""
import io, unittest, openpyxl
from erp_parse import parse, ErpFormatError, REQUIRED

def book(*rows):
    wb = openpyxl.Workbook(); buf = io.BytesIO()
    for r in rows: wb.active.append(r)
    wb.save(buf); buf.seek(0); return buf

class ErpFile(unittest.TestCase):
    def test_empty_sheet(self):
        with self.assertRaisesRegex(ErpFormatError, "전표 엑셀이 아닙니다"): parse(book())
    def test_other_excel(self):
        with self.assertRaisesRegex(ErpFormatError, "전표 엑셀이 아닙니다"): parse(book(["이름", "나이"], ["가", 1]))
    def test_missing_column(self):
        with self.assertRaisesRegex(ErpFormatError, "열이 없습니다: 적요"): parse(book([c for c in REQUIRED if c != "적요"]))
    def test_normal(self):
        row = dict(zip(REQUIRED, [None] * len(REQUIRED)), 전표번호="V", 전표행번호="V-001", 계정과목="복리후생비", 차변금액=1000)
        self.assertEqual(parse(book(REQUIRED, [row[c] for c in REQUIRED]))["V"]["sum_total"], 1000)

if __name__ == "__main__": unittest.main()
