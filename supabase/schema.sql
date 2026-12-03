-- ועד בית — מבנה מסד הנתונים (שלב 1: בניין ודירות)
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.
-- לפני ההרצה: החלף את YOUR_EMAIL@example.com בשורה האחרונה באימייל שלך.

-- ===== חברי ועד והרשאות =====
create table if not exists public.members (
  email      text primary key,
  name       text,
  role       text not null default 'member' check (role in ('admin', 'treasurer', 'member')),
  created_at timestamptz not null default now()
);

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where lower(email) = lower(auth.jwt() ->> 'email') and role = 'admin');
$$;

grant execute on function public.is_member() to authenticated;
grant execute on function public.is_admin() to authenticated;

-- ===== תיעוד מי שינה ומתי =====
create or replace function public.touch_row() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.jwt() ->> 'email';
  return new;
end $$;

-- ===== הבניין (שורה אחת) =====
create table if not exists public.building (
  id         int primary key default 1 check (id = 1),
  name       text not null,
  address    text,
  elevator   boolean not null default false,
  updated_at timestamptz,
  updated_by text
);
drop trigger if exists building_touch on public.building;
create trigger building_touch before insert or update on public.building
  for each row execute function public.touch_row();

-- ===== דירות =====
create table if not exists public.apartments (
  id         uuid primary key default gen_random_uuid(),
  number     text not null unique,
  floor      int  not null,
  direction  text,
  type       text not null default 'רגילה',
  rooms      numeric(3,1),
  parking    text,
  storage    text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by text
);
drop trigger if exists apartments_touch on public.apartments;
create trigger apartments_touch before insert or update on public.apartments
  for each row execute function public.touch_row();

-- ===== אבטחה: רק חברי ועד רואים ועורכים =====
alter table public.members    enable row level security;
alter table public.building   enable row level security;
alter table public.apartments enable row level security;

drop policy if exists "members read members" on public.members;
create policy "members read members" on public.members
  for select to authenticated using (public.is_member());

drop policy if exists "admin manages members" on public.members;
create policy "admin manages members" on public.members
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "members manage building" on public.building;
create policy "members manage building" on public.building
  for all to authenticated using (public.is_member()) with check (public.is_member());

drop policy if exists "members manage apartments" on public.apartments;
create policy "members manage apartments" on public.apartments
  for all to authenticated using (public.is_member()) with check (public.is_member());

-- ===== המנהל הראשון (אתה) =====
insert into public.members (email, name, role)
values ('YOUR_EMAIL@example.com', 'גזבר', 'admin')
on conflict (email) do update set role = 'admin';

-- להוספת חבר ועד נוסף בהמשך:
-- insert into public.members (email, name, role) values ('someone@gmail.com', 'שם', 'member');
