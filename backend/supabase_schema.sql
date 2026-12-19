-- Supabase 스키마. Supabase 대시보드 SQL Editor에 붙여 넣고 Run.
-- 개인정보 원칙: 카드번호·카드 소유자 컬럼은 어디에도 두지 않는다.
create table employees (emp_no text primary key, name text not null, dept text, synced_at timestamptz default now());
create table expenses (
  id bigint generated always as identity primary key,
  emp_no text not null references employees(emp_no), dept text, image_path text,
  biz_no text, vendor text, paid_on date, approval_no text,
  total_amount integer, taxable_supply integer, tax_free_amount integer, vat integer,
  expense_amount integer generated always as (total_amount - coalesce(vat,0)) stored,
  account text, sub_account text, project_code text, project_name text, purpose text, region_city text,
  ai_filled boolean default false, created_at timestamptz default now(), updated_at timestamptz default now(), deleted_at timestamptz);
create index ix_expenses_emp_paid on expenses(emp_no, paid_on);
create index ix_expenses_dept_paid on expenses(dept, paid_on);
create table expense_companions (
  id bigint generated always as identity primary key,
  expense_id bigint not null references expenses(id) on delete cascade,
  emp_no text references employees(emp_no), outside_name text,
  check (emp_no is not null or outside_name is not null));
create index ix_companions_expense on expense_companions(expense_id);
create table verify_sets (id bigint generated always as identity primary key, label text, status text default 'uploaded', created_at timestamptz default now());
create table source_files (
  id bigint generated always as identity primary key,
  set_id bigint not null references verify_sets(id) on delete cascade,
  kind text not null check (kind in ('erp','receipt')), filename text not null, voucher_no text, sha256 text, stored_path text);
create index ix_source_files_set on source_files(set_id);
create table erp_rows (
  set_id bigint not null references verify_sets(id) on delete cascade,
  line_no text not null, voucher_no text not null,
  role text not null check (role in ('expense','vat','total')),
  account text, mgmt2 text, debit integer, credit integer, memo text, vendor text, vendor_biz_no text,
  mgmt3_date date, writer_emp_no text, dept text, raw jsonb, primary key (set_id, line_no));
create index ix_erp_rows_voucher on erp_rows(set_id, voucher_no);
create table erp_txns (
  id bigint generated always as identity primary key,
  set_id bigint not null references verify_sets(id) on delete cascade,
  voucher_no text not null, expense_line text not null, vat_line text, paid_on date, vendor text, vendor_biz_no text,
  expense_amt integer, vat_amt integer, taxable_supply integer, total_amt integer,
  foreign key (set_id, expense_line) references erp_rows(set_id, line_no) on delete cascade,
  foreign key (set_id, vat_line) references erp_rows(set_id, line_no) on delete cascade);
create index ix_erp_txns_voucher on erp_txns(set_id, voucher_no);
create table extracted_receipts (
  id bigint generated always as identity primary key,
  set_id bigint not null references verify_sets(id) on delete cascade,
  file_id bigint not null references source_files(id) on delete cascade,
  voucher_no text, page_no integer, seq integer, bbox jsonb, crop_path text, paid_on date, vendor text, biz_no text,
  approval_no text, region_city text, total_amt integer, taxable_supply integer, tax_free_amt integer, vat integer,
  other_amounts jsonb, unreadable_fields jsonb, confidence real);
create index ix_extracted_set_voucher on extracted_receipts(set_id, voucher_no);
create index ix_extracted_file on extracted_receipts(file_id);
create table results (
  id bigint generated always as identity primary key,
  set_id bigint not null references verify_sets(id) on delete cascade,
  txn_id bigint references erp_txns(id) on delete cascade,
  receipt_id bigint references extracted_receipts(id) on delete cascade,
  verdict text not null check (verdict in ('일치','불일치','확인 필요')),
  reason_code text, reason text, reviewed boolean default false, reviewed_at timestamptz);
create index ix_results_set_verdict on results(set_id, verdict);
create index ix_results_txn on results(txn_id);
create index ix_results_receipt on results(receipt_id);
create table result_fields (
  id bigint generated always as identity primary key,
  result_id bigint not null references results(id) on delete cascade,
  field text not null, erp_value text, receipt_value text, ok boolean, target_line text, target_col text, suggested text);
create index ix_result_fields_result on result_fields(result_id);
create view monthly_by_emp with (security_invoker = true) as
  select to_char(paid_on,'YYYY-MM') as month, emp_no, count(*) as cnt, sum(total_amount) as total, sum(vat) as vat, sum(expense_amount) as expense
  from expenses where deleted_at is null group by 1,2;
create view monthly_by_dept with (security_invoker = true) as
  select to_char(paid_on,'YYYY-MM') as month, dept, count(*) as cnt, sum(total_amount) as total, sum(vat) as vat, sum(expense_amount) as expense
  from expenses where deleted_at is null group by 1,2;
-- RLS ON, 정책 없음: 브라우저 키로 접근 불가, 백엔드 secret 키만 접근
alter table employees enable row level security;
alter table expenses enable row level security;
alter table expense_companions enable row level security;
alter table verify_sets enable row level security;
alter table source_files enable row level security;
alter table erp_rows enable row level security;
alter table erp_txns enable row level security;
alter table extracted_receipts enable row level security;
alter table results enable row level security;
alter table result_fields enable row level security;
insert into storage.buckets (id, name, public) values ('receipts','receipts', false) on conflict (id) do nothing;
