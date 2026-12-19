-- 기존 Supabase 프로젝트에서 관리자 확인 완료 건의 수정/삭제를 DB 수준에서 차단.
-- schema.sql 적용 후 SQL Editor에서 실행. 기존 데이터 자체는 변경하지 않는다.
create or replace function public.guard_confirmed_receipt()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if old.verify_status = 'confirmed' then
    raise exception 'Confirmed receipt is locked' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists guard_confirmed_receipt on public.receipts;
create trigger guard_confirmed_receipt
before update or delete on public.receipts
for each row execute function public.guard_confirmed_receipt();

create or replace function public.guard_confirmed_companions()
returns trigger language plpgsql set search_path = public, pg_temp as $$
declare
  target_id uuid;
  parent_status text;
begin
  -- INSERT/DELETE/UPDATE 어느 경로에서도 완료된 영수증에 연결된 인원을 바꾸지 못한다.
  if tg_op <> 'INSERT' then
    select verify_status into parent_status from public.receipts where id = old.receipt_id for update;
    if parent_status = 'confirmed' then
      raise exception 'Confirmed receipt is locked' using errcode = '55000';
    end if;
  end if;
  if tg_op <> 'DELETE' then
    target_id := new.receipt_id;
    select verify_status into parent_status from public.receipts where id = target_id for update;
    if parent_status = 'confirmed' then
      raise exception 'Confirmed receipt is locked' using errcode = '55000';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists guard_confirmed_companions on public.receipt_companions;
create trigger guard_confirmed_companions
before insert or update or delete on public.receipt_companions
for each row execute function public.guard_confirmed_companions();
