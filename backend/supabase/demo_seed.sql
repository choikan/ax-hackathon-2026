-- 반드시 별도로 만든 공개 DEMO Supabase DB에 schema.sql을 실행한 뒤 적용한다.
-- 실제 기업 데이터, 이름, 카드번호는 이 파일에 없다.
insert into public.accounts(code, name, parent_code) values
  ('DEMO-FOOD','(판)복리후생비',null), ('DEMO-FOOD-MEAL','식비','DEMO-FOOD'),
  ('DEMO-TRAVEL','(판)여비교통비',null), ('DEMO-TRAVEL-TAXI','교통비','DEMO-TRAVEL'),
  ('DEMO-SUPPLY','(판)소모품비',null), ('DEMO-SUPPLY-OFFICE','사무용품','DEMO-SUPPLY')
on conflict (code) do nothing;
-- 여기서 실제 전표 파일이나 ERP 시드를 실행해서는 안 된다.

-- 예시 확인 대상 1건. 신규 가상 영수증도 등록하여 월별 내역/엑셀을 확인할 수 있다.
insert into public.receipts(
 id, employee_id, image_path, image_hash, biz_no, vendor, paid_at,
 total, taxable_supply, tax_free, vat, account_code, sub_account_code, project_id, region_city, verify_status
) values (
 '10000000-0000-4000-8000-000000000001', '12:가상직원1', 'demo/seed/example.jpg',
 'demo-seed-receipt-001', '0000000000', '가상 테스트 식당', current_date,
 11000, 10000, 0, 1000, 'DEMO-FOOD', 'DEMO-FOOD-MEAL', 'P-DEMO-01', '가상시', 'unverified'
) on conflict (id) do nothing;
