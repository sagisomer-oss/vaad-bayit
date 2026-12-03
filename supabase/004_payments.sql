-- ועד בית — עדכון 004: גבייה (תעריפים, תשלומים והגדרות גבייה לבניין)
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.

-- ===== הרשאת גזבר =====
-- רק מנהל או גזבר יכולים לרשום תשלומים ולקבוע תעריפים. חברי ועד אחרים רואים בלבד.
create or replace function public.is_treasurer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members
                 where lower(email) = lower(auth.jwt() ->> 'email') and role in ('admin', 'treasurer'));
$$;
grant execute on function public.is_treasurer() to authenticated;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.members where lower(email) = lower(auth.jwt() ->> 'email') limit 1;
$$;
grant execute on function public.my_role() to authenticated;

-- ===== הגדרות גבייה לבניין =====
alter table public.buildings add column if not exists billing_start     date not null default date_trunc('month', now())::date;
alter table public.buildings add column if not exists billing_frequency text not null default 'monthly';
alter table public.buildings add column if not exists payment_methods   text[] not null default array['bank'];
alter table public.buildings add column if not exists payment_info      text;
alter table public.buildings drop constraint if exists buildings_billing_frequency_check;
alter table public.buildings add constraint buildings_billing_frequency_check
  check (billing_frequency in ('monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual', 'flexible'));

-- ===== תעריף חודשי לדירה (עם היסטוריה) =====
create table if not exists public.apartment_dues (
  id             uuid primary key default gen_random_uuid(),
  apartment_id   uuid not null references public.apartments(id) on delete cascade,
  amount         numeric(10,2) not null check (amount >= 0),
  effective_from date not null,
  created_at     timestamptz not null default now(),
  created_by     text default (auth.jwt() ->> 'email'),
  unique (apartment_id, effective_from)
);
create index if not exists apartment_dues_apt_idx on public.apartment_dues (apartment_id);

-- ===== תשלומים =====
create table if not exists public.payments (
  id           uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  amount       numeric(10,2) not null check (amount > 0),
  received_at  date not null,                 -- תאריך קבלת הכסף (הגזבר מזין)
  method       text not null default 'bank',
  reference    text,                          -- אסמכתא (לא חובה)
  notes        text,
  created_at   timestamptz not null default now(),   -- מתי הגזבר אישר ורשם
  created_by   text default (auth.jwt() ->> 'email'),
  voided_at    timestamptz,                   -- ביטול תשלום (לא נמחק, נשאר לתיעוד)
  voided_by    text,
  void_reason  text
);
create index if not exists payments_apt_idx on public.payments (apartment_id);

-- ===== הרשאות =====
alter table public.apartment_dues enable row level security;
alter table public.payments       enable row level security;

drop policy if exists "members read dues" on public.apartment_dues;
create policy "members read dues" on public.apartment_dues for select to authenticated using (public.is_member());
drop policy if exists "treasurer writes dues" on public.apartment_dues;
create policy "treasurer writes dues" on public.apartment_dues for all to authenticated
  using (public.is_treasurer()) with check (public.is_treasurer());

drop policy if exists "members read payments" on public.payments;
create policy "members read payments" on public.payments for select to authenticated using (public.is_member());
drop policy if exists "treasurer inserts payments" on public.payments;
create policy "treasurer inserts payments" on public.payments for insert to authenticated with check (public.is_treasurer());
drop policy if exists "treasurer updates payments" on public.payments;
create policy "treasurer updates payments" on public.payments for update to authenticated
  using (public.is_treasurer()) with check (public.is_treasurer());
-- אין מדיניות מחיקה: תשלום לא נמחק, רק מבוטל.
