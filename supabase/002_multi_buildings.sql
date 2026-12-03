-- ועד בית — עדכון 002: תמיכה בכמה בניינים
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.
-- בטוח להריץ גם אם כבר הקמת בניין: הבניין והדירות הקיימים עוברים לבד למבנה החדש.

-- ===== טבלת בניינים =====
create table if not exists public.buildings (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  address    text,
  elevator   boolean not null default false,
  emoji      text not null default '🏢',
  color      text not null default 'violet',
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  updated_by text
);
drop trigger if exists buildings_touch on public.buildings;
create trigger buildings_touch before insert or update on public.buildings
  for each row execute function public.touch_row();

alter table public.buildings enable row level security;
drop policy if exists "members manage buildings" on public.buildings;
create policy "members manage buildings" on public.buildings
  for all to authenticated using (public.is_member()) with check (public.is_member());

-- ===== שיוך דירות לבניין =====
alter table public.apartments add column if not exists building_id uuid references public.buildings(id) on delete cascade;

-- העברת הבניין הקיים (אם יש) לטבלה החדשה
do $$
declare bid uuid;
begin
  if not exists (select 1 from public.buildings) then
    if to_regclass('public.building') is not null and exists (select 1 from public.building) then
      insert into public.buildings (name, address, elevator)
        select name, address, elevator from public.building limit 1
        returning id into bid;
    elsif exists (select 1 from public.apartments) then
      insert into public.buildings (name) values ('הבניין שלי') returning id into bid;
    end if;
  end if;
  update public.apartments
     set building_id = (select id from public.buildings order by created_at limit 1)
   where building_id is null;
end $$;

alter table public.apartments alter column building_id set not null;

-- מספר דירה ייחודי בתוך כל בניין (ולא בכל המערכת)
alter table public.apartments drop constraint if exists apartments_number_key;
alter table public.apartments drop constraint if exists apartments_building_number_key;
alter table public.apartments add constraint apartments_building_number_key unique (building_id, number);
create index if not exists apartments_building_idx on public.apartments (building_id);

-- הטבלה הישנה (בניין יחיד) כבר לא בשימוש
drop table if exists public.building;
