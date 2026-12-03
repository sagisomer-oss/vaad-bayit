-- ועד בית — עדכון 005: פרטי חשבון בנק לבניין, אמצעי תשלום קבוע לדירה, ואישור "שילמתי" מהדייר אחרי תזכורת
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.

-- ===== פרטי חשבון הבנק של הבניין =====
alter table public.buildings add column if not exists bank_name    text;
alter table public.buildings add column if not exists bank_branch  text;
alter table public.buildings add column if not exists bank_account text;
alter table public.buildings add column if not exists bank_holder  text;
alter table public.buildings add column if not exists bit_phone    text;

-- ===== אמצעי תשלום קבוע של הדירה (למשל הוראת קבע) =====
alter table public.apartments add column if not exists preferred_method text;

-- ===== דיווחי "שילמתי" מדיירים (רק דרך קישור מתזכורת, ממתינים לאישור הגזבר) =====
create table if not exists public.payment_reports (
  id           uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  amount       numeric(10,2),
  paid_on      date,
  method       text,
  reference    text,
  note         text,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  payment_id   uuid references public.payments(id) on delete set null,
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz,
  reviewed_by  text
);
create index if not exists payment_reports_apt_idx on public.payment_reports (apartment_id, status);

alter table public.payment_reports enable row level security;
drop policy if exists "members read reports" on public.payment_reports;
create policy "members read reports" on public.payment_reports for select to authenticated using (public.is_member());
drop policy if exists "treasurer updates reports" on public.payment_reports;
create policy "treasurer updates reports" on public.payment_reports for update to authenticated
  using (public.is_treasurer()) with check (public.is_treasurer());

-- מה שדף "שילמתי" מציג לדייר: שם הבניין, מספר הדירה, פרטי תשלום. בלי פרטים של דיירים אחרים.
create or replace function public.pay_link_info(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a record; b record;
begin
  select * into a from apartments where invite_token = p_token;
  if not found then return null; end if;
  select * into b from buildings where id = a.building_id;
  return jsonb_build_object(
    'building', jsonb_build_object('name', b.name, 'emoji', b.emoji, 'color', b.color,
      'bank_name', b.bank_name, 'bank_branch', b.bank_branch, 'bank_account', b.bank_account,
      'bank_holder', b.bank_holder, 'bit_phone', b.bit_phone, 'payment_methods', b.payment_methods),
    'apartment', jsonb_build_object('number', a.number, 'preferred_method', a.preferred_method));
end $$;

create or replace function public.submit_payment_report(p_token uuid, p_payload jsonb) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare apt_id uuid;
begin
  if p_payload is null or length(p_payload::text) > 2000 then raise exception 'invalid payload'; end if;
  select id into apt_id from apartments where invite_token = p_token;
  if apt_id is null then raise exception 'invalid link'; end if;
  if (select count(*) from payment_reports where apartment_id = apt_id and status = 'pending') >= 5 then
    raise exception 'too many pending reports';
  end if;
  insert into payment_reports (apartment_id, amount, paid_on, method, reference, note)
  values (apt_id,
          nullif(p_payload ->> 'amount', '')::numeric,
          nullif(p_payload ->> 'paid_on', '')::date,
          left(p_payload ->> 'method', 30),
          left(p_payload ->> 'reference', 100),
          left(p_payload ->> 'note', 500));
  return true;
end $$;

revoke all on function public.pay_link_info(uuid) from public;
revoke all on function public.submit_payment_report(uuid, jsonb) from public;
grant execute on function public.pay_link_info(uuid) to anon, authenticated;
grant execute on function public.submit_payment_report(uuid, jsonb) to anon, authenticated;
