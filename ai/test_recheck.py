"""실행: python -m unittest test_recheck (ai 폴더에서). 값은 모두 지어낸 테스트용"""
import os, tempfile, unittest
from PIL import Image
from recheck import balanced, combine, counterpart, enhance
from match import judge
from test_match import R, T

class Recheck(unittest.TestCase):
    def test_same_clears_blur(self): self.assertEqual(combine(R(confidence="low"), R())["confidence"], "high")
    def test_balanced_one_wins(self):
        self.assertEqual(combine(R(total=11700), R())["total"], 11000)
        self.assertNotIn("conflict", combine(R(), R(total=11700)))
    def test_conflict_is_unsure(self):
        x = combine(R(total=22000, supply=20000, vat=2000), R())
        self.assertEqual(judge(x, T())[0], "확인 필요")
    def test_conflict_needs_review_even_when_one_matches(self): self.assertEqual(judge(combine(R(), R(pay_date="2026-11-08")), T())[0], "확인 필요")
    def test_date_conflict(self): self.assertEqual(combine(R(), R(pay_date="2026-11-08"))["conflict"], {"pay_date": "2026-11-08"})
    def test_no_counterpart_keeps_first(self): self.assertEqual(combine(R(), None), R())
    def test_error_recovered(self): self.assertFalse(combine(dict(error="x", confidence="low"), R())["error"])
    def test_counterpart(self):
        a, b = R(), R(approval_no="2", total=5000, vendor="다라식당", biz_no=None)
        self.assertIs(counterpart(R(total=11700), [b, a]), a)
        self.assertIsNone(counterpart(R(), [R(), R()]))
    def test_balanced(self): self.assertEqual([balanced(R()), balanced(R(total=1)), balanced(R(vat=None))], [True, False, None])
    def test_enhance_removes_shadow(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "a.png"); im = Image.new("RGB", (400, 800), (240, 240, 240)); im.paste((120, 120, 120), (200, 0, 400, 800)); im.save(p)
            with Image.open(enhance(p)) as out:
                self.assertEqual(max(out.size), 1600); self.assertGreater(min(out.getpixel((780, 800))), 225)

if __name__ == "__main__": unittest.main()
