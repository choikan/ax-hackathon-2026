"""실행: python -m unittest test_match (ai 폴더에서). 값은 모두 지어낸 테스트용"""
import unittest
from match import match_voucher, judge, valid_biz_no

def R(**k): return {**dict(vendor="가나편의점", biz_no="1234567891", pay_date="2026-11-03", total=11000, supply=10000, vat=1000, tax_free=0, bag_fee=0, approval_no="1", confidence="high"), **k}
def T(**k): return {**dict(cost_row="V-001", vat_row="V-002", vendor="가나편의점", biz_no="123-45-67891", sub="국내식비", date="2026-11-03", cost=10000, vat=1000, supply=10000, total=11000), **k}
def recs(x): return {(k["row"], k["col"]): k["to"] for k in x}

class Judge(unittest.TestCase):
    def test_ok(self): self.assertEqual(judge(R(), T())[0], "일치")
    def test_bag(self):
        s, d, r = judge(R(total=11100, bag_fee=100), T(cost=10100, supply=10100, total=11100))
        self.assertEqual((s, recs(r)), ("불일치", {("V-002", "관리항목값2"): 10000}))
    def test_bag_not_read(self):
        self.assertEqual(judge(R(total=11100), T(cost=10100, supply=10100, total=11100))[0], "불일치")
    def test_vat_zero(self):
        s, d, r = judge(R(vat=0, supply=11000), T())
        self.assertEqual((s, recs(r)), ("불일치", {("V-001", "차변금액"): 11000, ("V-002", "차변금액"): 0, ("V-002", "관리항목값2"): 0}))
    def test_one_won(self): self.assertEqual(judge(R(supply=9999, vat=1001), T())[0], "불일치")
    def test_total_only(self):
        s, d, r = judge(R(total=11500, tax_free=500), T())
        self.assertEqual((s, recs(r)), ("불일치", {("V-001", "차변금액"): 10500}))
    def test_unreadable_is_not_zero(self):
        for k in ("total", "vat", "pay_date"):
            s, d, r = judge(R(**{k: None}), T())
            self.assertEqual((s, r), ("확인 필요", []), k)
    def test_no_vat_row_and_no_vat_printed(self):
        self.assertEqual(judge(R(vat=None, supply=None), T(vat_row=None, vat=0, supply=None, cost=11000))[0], "확인 필요")
    def test_taxi(self):
        self.assertEqual(judge(R(vendor="카카오T"), T(sub="택시비", vat_row=None, vat=0, supply=None, cost=11000))[0], "일치")
    def test_vat_not_claimed_is_note(self):
        s, d, r = judge(R(), T(vat_row=None, vat=0, supply=None, cost=11000))
        self.assertEqual((s, r, d[0]["item"]), ("일치", [], "부가세"))
    def test_rounding_discount(self):
        s, d, r = judge(R(total=10992), T(cost=9500, total=10500))
        self.assertEqual((s, recs(r)), ("불일치", {("V-001", "차변금액"): 9992}))
    def test_supply_not_printed(self):
        self.assertEqual(judge(R(supply=None), T())[0], "일치")
        self.assertEqual(judge(R(supply=None, vat=500), T(vat=500))[0], "확인 필요")
    def test_biz_no_differs_needs_review(self):
        s, d, r = judge(R(biz_no="1111111119"), T()); self.assertEqual((s, d[0]["item"]), ("확인 필요", "사업자번호"))
    def test_low_confidence_but_consistent(self):
        self.assertEqual(judge(R(total=11100, bag_fee=100, confidence="low"), T(cost=10100, supply=10100, total=11100))[0], "불일치")
    def test_bag_counted_twice(self):
        self.assertEqual(judge(R(total=11100, tax_free=100, bag_fee=100), T(cost=10100, supply=10100, total=11100))[0], "불일치")
    def test_year_misread(self):
        self.assertEqual(judge(R(pay_date="2016-11-03"), T())[0], "확인 필요")
        self.assertNotEqual(judge(R(pay_date="2026-11-13"), T())[0], "일치")
    def test_misread(self): self.assertEqual(judge(R(supply=8000), T())[0], "확인 필요")
    def test_low_confidence(self): self.assertEqual(judge(R(supply=9999, vat=1001, confidence="low"), T())[0], "확인 필요")
    def test_vendor_alias(self):
        self.assertEqual(judge(R(vendor="XYZ", biz_no=None), T())[0], "확인 필요")
        self.assertEqual(judge(R(vendor="XYZ"), T())[0], "일치")
    def test_unread_vendor_even_with_biz(self):
        self.assertEqual(judge(R(vendor=None), T())[0], "확인 필요")
    def test_unread_tax_free(self):
        self.assertEqual(judge(R(tax_free=None), T())[0], "확인 필요")
    def test_internal_sum_mismatch_even_when_erp_matches(self):
        self.assertEqual(judge(R(tax_free=5000), T())[0], "확인 필요")
    def test_bizno(self): self.assertTrue(valid_biz_no("123-45-67891")); self.assertIsNone(valid_biz_no("1234567890"))

class Match(unittest.TestCase):
    def st(self, r, t, **k): return [(x["receipt"], x["tx"], x["status"]) for x in match_voucher(r, t, **k)[0]]
    def test_duplicate_receipt(self):
        out, dup = match_voucher([R(), R()], [T()])
        self.assertEqual(dup, ["1"]); self.assertIn("중복", out[1]["diffs"][0]["reason"])
    def test_repeated_real_purchases(self):
        self.assertEqual({s for *_, s in self.st([R(), R(approval_no="2")], [T(), T(cost_row="V-003")])}, {"일치"})
    def test_duplicate_voucher(self):
        out, _ = match_voucher([R()], [T(), T(cost_row="V-003")])
        self.assertIn("전표 중복", out[1]["diffs"][0]["reason"])
    def test_exact_first(self):
        t = [T(cost=9000, total=10000, cost_row="V-003"), T()]
        self.assertIn((0, 1, "일치"), self.st([R()], t))
    def test_wrong_amount_still_linked(self): self.assertEqual(self.st([R(total=9000, supply=8182, vat=818)], [T()]), [(0, 0, "불일치")])
    def test_amount_only_is_unsure(self):
        self.assertEqual(self.st([R(vendor="QQ", biz_no=None, pay_date="2026-11-20")], [T()])[0][2], "확인 필요")
    def test_same_purchase_other_document(self):
        out, _ = match_voucher([R(), R(approval_no=None)], [T()]); self.assertEqual(out[1]["diffs"][0]["item"], "중복")
    def test_split_payment(self):
        out, _ = match_voucher([R(), R(approval_no="2", total=5000, supply=4545, vat=455)], [T()])
        self.assertIn("분할", out[1]["diffs"][0]["reason"])
    def test_error_receipt(self):
        out, _ = match_voucher([dict(error="x")], [T()], unread=1)
        self.assertEqual(len(out), 2); self.assertIn("1장", out[0]["diffs"][0]["reason"]); self.assertIn("판독 불가", out[1]["diffs"][0]["reason"])

if __name__ == "__main__": unittest.main()
