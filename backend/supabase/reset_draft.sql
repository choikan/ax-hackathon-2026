-- 오전에 먼저 적용했던 Python 초안 스키마를 지운다 (모두 빈 테이블).
-- 이걸 실행한 다음 schema.sql 을 실행한다. 버킷 receipts 는 그대로 둔다.
drop view if exists monthly_by_emp, monthly_by_dept;
drop table if exists result_fields, results, extracted_receipts, erp_txns, erp_rows,
  source_files, verify_sets, expense_companions, expenses, employees cascade;
