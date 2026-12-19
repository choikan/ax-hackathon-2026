-- AX 해커톤 세션 1 · 영수증 관리
-- Supabase SQL Editor에서 한 번 실행

create extension if not exists pgcrypto;

-- 계정과목 / 세부계정 (제공 목록을 seed)
create table accounts (
  code text primary key,
  name text not null,
  parent_code text references accounts(code)   -- null이면 계정과목, 있으면 세부계정
);

-- ERP 회계처리 완료 전표 (제공 엑셀을 seed)
create table erp_vouchers (
  id uuid primary key default gen_random_uuid(),
  voucher_no text,
  approval_no text,
  biz_no text,
  vendor text,
  paid_at date,
  total integer,
  taxable_supply integer,
  tax_free integer,
  vat integer,
  account_code text,
  project_id text,
  raw jsonb                                     -- 원본 행 그대로
);
create index on erp_vouchers (approval_no);
create index on erp_vouchers (biz_no, paid_at, total);

-- 영수증
create table receipts (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null default 'demo-employee',
  image_path text not null,
  image_hash text not null unique,              -- 중복 등록 차단
  biz_no text,
  vendor text,
  paid_at date,
  approval_no text,
  total integer,
  taxable_supply integer,
  tax_free integer default 0,
  vat integer default 0,
  expense_amount integer generated always as (coalesce(total,0) - coalesce(vat,0)) stored,
  account_code text references accounts(code),
  sub_account_code text references accounts(code),
  project_id text,
  address text,
  region_city text,
  is_foreign boolean default false,
  currency text default 'KRW',
  items jsonb,                                  -- 해외: [{name, nameKo, amount}]
  ai_raw jsonb,                                 -- AI 원본 응답
  ai_status text default 'pending' check (ai_status in ('pending','done','failed')),
  verify_status text default 'unverified'
    check (verify_status in ('unverified','match','mismatch','warn','confirmed')),
  created_at timestamptz default now()
);
create index on receipts (employee_id, created_at desc);

-- 동반 인원
create table receipt_companions (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references receipts(id) on delete cascade,
  employee_id text,                             -- 사원 검색(API)으로 고른 경우
  employee_name text,
  external_name text,                           -- 외부 인원 직접 입력
  check (employee_id is not null or external_name is not null)
);

-- 검증 결과 (항목별)
create table validation_results (
  id uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references receipts(id) on delete cascade,
  voucher_id uuid references erp_vouchers(id),
  field text not null,
  label text not null,
  receipt_value text,
  ai_value text,
  voucher_value text,
  status text not null check (status in ('ok','mismatch','warn')),
  message text,
  created_at timestamptz default now()
);
create index on validation_results (receipt_id);

-- 변경 이력
create table audit_logs (
  id bigint generated always as identity primary key,
  receipt_id uuid references receipts(id) on delete cascade,
  actor text not null,                          -- 'demo-employee' / 'admin'
  action text not null,                         -- create / update / verify / confirm
  before jsonb,
  after jsonb,
  at timestamptz default now()
);

-- 보안: 모든 테이블 RLS 켬, anon 정책 없음
-- → 브라우저에서 직접 접근 불가, 서버 라우트(service role)로만 접근
alter table accounts enable row level security;
alter table erp_vouchers enable row level security;
alter table receipts enable row level security;
alter table receipt_companions enable row level security;
alter table validation_results enable row level security;
alter table audit_logs enable row level security;

-- 비공개 Storage 버킷
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false)
on conflict (id) do nothing;

-- [실서비스용 예시, 데모에선 실행 안 함] Supabase Auth 도입 시
-- alter table receipts alter column employee_id type uuid using null;
-- create policy "own receipts" on receipts for select to authenticated
--   using (employee_id = auth.uid());
-- create policy "admin all" on receipts for all to authenticated
--   using ((auth.jwt() ->> 'role') = 'admin');
