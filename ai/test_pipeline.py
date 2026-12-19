"""실행: python -m unittest test_pipeline (ai 폴더에서). 값은 모두 지어낸 테스트용"""
import json, os, tempfile, unittest
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
import pymupdf
from extract import extract
from pipeline import guess_voucher, load_cache, remember, _build
from test_match import T

def pdf(path, color):
    d = pymupdf.open(); d.new_page().draw_rect((0, 0, 300, 300), fill=color); d.save(path); d.close()

class Files(unittest.TestCase):
    def setUp(self): self.t = tempfile.TemporaryDirectory(); self.d = self.t.name
    def tearDown(self): self.t.cleanup()
    def test_unnamed_files_do_not_overwrite(self):
        a, b = os.path.join(self.d, "1.pdf"), os.path.join(self.d, "2.pdf"); pdf(a, (1, 0, 0)); pdf(b, (0, 0, 1))
        x, y = extract(a, self.d + "/u")[0], extract(b, self.d + "/u")[0]
        self.assertNotEqual(x["file"], y["file"])
        with Image.open(x["file"]) as im: self.assertEqual(im.convert("RGB").getpixel((50, 50)), (255, 0, 0))
    def test_same_file_at_once(self):
        a = os.path.join(self.d, "1.pdf"); pdf(a, (1, 0, 0))
        with ThreadPoolExecutor(8) as ex: r = list(ex.map(lambda _: extract(a, self.d + "/u")[0]["sha1"], range(24)))
        self.assertEqual(len(set(r)), 1)
    def test_cache_keeps_everyone(self):
        p = os.path.join(self.d, "c.json")
        with ThreadPoolExecutor(8) as ex: list(ex.map(lambda i: remember(p, str(i), [i]), range(60)))
        self.assertEqual(len(load_cache(p)), 60); self.assertEqual(len(os.listdir(self.d)), 1)

class Guess(unittest.TestCase):
    tx = lambda self, *a: dict(txs=[dict(date=d, total=t) for d, t in a])
    def go(self, erp, *rs):
        u = [dict(kind="image", sha1="a", source="1.pdf", voucher=None)]
        guess_voucher(erp, u, {"a": [dict(pay_date=d, total=t) for d, t in rs]}); return u[0]["voucher"]
    def test_best(self): self.assertEqual(self.go({"A": self.tx(("d1", 1), ("d2", 2)), "B": self.tx(("d1", 1))}, ("d1", 1), ("d2", 2)), "A")
    def test_tie(self): self.assertIsNone(self.go({"A": self.tx(("d1", 1)), "B": self.tx(("d1", 1))}, ("d1", 1)))
    def test_too_few(self): self.assertIsNone(self.go({"A": self.tx(("d1", 1))}, ("d1", 1), ("d2", 2), ("d3", 3)))
    def test_nothing_read(self): self.assertIsNone(self.go({"A": self.tx(("d1", 1))}, (None, None)))

class MissingReceipt(unittest.TestCase):
    def test_voucher_without_receipt_counts_each_transaction(self):
        result = _build({"V": dict(txs=[T(), T(cost_row="V-003")], payable_total=22000, sum_total=22000)}, [], {})[0]
        self.assertEqual(len(result["items"]), 2)
        self.assertTrue(all(i["status"] == "확인 필요" for i in result["items"]))
        self.assertEqual(result["items"][1]["tx_data"]["cost_row"], "V-003")
        self.assertTrue(any("영수증이 없습니다" in w for w in result["warnings"]))

if __name__ == "__main__": unittest.main()
