"""가상 파일·가상 자격증명만 사용하는 보안 회귀 테스트."""
import os
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
import api
from vlm import approved_provider

class Security(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(api.app, base_url="http://127.0.0.1")

    def test_fail_closed(self):
        with patch.dict(os.environ, {"AX_VERIFY_MODE":"locked"}, clear=False):
            self.assertEqual(self.client.get("/api/health").status_code, 503)

    def test_external_origin(self):
        with patch.dict(os.environ, {"AX_VERIFY_MODE":"private", "NO_VLM":"1"}, clear=False):
            self.assertEqual(self.client.get("/api/health",headers={"Origin":"https://external.invalid"}).status_code, 403)
            self.assertEqual(self.client.get("/api/health",headers={"Origin":"http://localhost:3000"}).status_code, 200)

    def test_no_external_llm_for_actual(self):
        with patch.dict(os.environ, {"AX_VERIFY_MODE":"private", "VLM_PROVIDER":"openai", "NO_VLM":"0"}, clear=False):
            self.assertFalse(approved_provider())
            response=self.client.post("/api/verify", files=[("erp",("test.xlsx",b"x")),("receipts",("test.pdf",b"x"))])
            self.assertEqual(response.status_code, 403)

    def test_public_response_excludes_private_fields(self):
        r=[{"duplicates":["test"],"items":[{"status":"일치",
             "receipt_data":{"total":1100, "card_number":"test", "memo":"test", "file":"/private/receipt.png"},
             "tx_data":{"vendor":"가상상점","writer":"test","emp_no":"test","dept":"test","memo":"test"}}]}]
        result=api.public_result(r,private_image=True)
        self.assertEqual(result[0]["items"][0]["receipt_data"],{"total":1100,"file":"receipt.png"})
        self.assertEqual(result[0]["items"][0]["tx_data"],{"vendor":"가상상점"})
        self.assertNotIn("duplicates", result[0])

    def test_demo_image_denied(self):
        with patch.dict(os.environ, {"AX_VERIFY_MODE":"demo"}, clear=False):
            self.assertEqual(self.client.get("/api/image",params={"path":"test.png"}).status_code,404)

if __name__ == "__main__":
    unittest.main()
