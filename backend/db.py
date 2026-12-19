"""Supabase 연결 모듈 (백엔드 전용).
모든 테이블은 RLS가 켜져 있고 정책이 없어서 브라우저(anon/publishable 키)로는 읽을 수 없다.
백엔드만 SUPABASE_SECRET_KEY(service_role)로 접근한다. 이 키는 프론트엔드나 git에 절대 넣지 않는다.

pip install supabase python-dotenv
"""
import os
from functools import lru_cache
from dotenv import load_dotenv
from supabase import create_client, Client

load_dotenv(os.path.join(os.path.dirname(__file__), "..", ".env"))
load_dotenv()

@lru_cache
def sb() -> Client:
    return create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SECRET_KEY"])

BUCKET = "receipts"  # 비공개 버킷. 카드번호를 가린 이미지만 올린다.

def upload_image(local_path: str, remote_path: str) -> str:
    with open(local_path, "rb") as f:
        sb().storage.from_(BUCKET).upload(remote_path, f.read(), {"content-type": "image/jpeg", "upsert": "true"})
    return remote_path

def signed_url(remote_path: str, seconds: int = 600) -> str:
    """화면 표시용 임시 URL (10분)."""
    return sb().storage.from_(BUCKET).create_signed_url(remote_path, seconds)["signedURL"]

def monthly_summary(month: str, by: str = "emp"):
    """월말 취합. by='emp' 또는 'dept'. month='2026-11'."""
    view = "monthly_by_emp" if by == "emp" else "monthly_by_dept"
    return sb().table(view).select("*").eq("month", month).execute().data

def insert_rows(table: str, rows: list, chunk: int = 500):
    out = []
    for i in range(0, len(rows), chunk):
        out += sb().table(table).insert(rows[i:i + chunk]).execute().data
    return out
