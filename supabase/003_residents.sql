-- ועד בית — עדכון 003: דיירים, אנשי קשר וטופס מילוי עצמי לדיירים
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.

-- ===== פרטי משק הבית בדירה =====
alter table public.apartments add column if not exists family_name  text;
alter table public.apartments add column if not exists is_rented    boolean not null default false;
alter table public.apartments add column if not exists payer        text not null default 'owner';
alter table public.apartments add column if not exists invite_token uuid not null default gen_random_uuid();
alter table public.apartments drop constraint if exists apartments_payer_check;
alter table public.apartments add constraint apartments_payer_check check (payer in ('owner', 'tenant'));
create unique index if not exists apartments_invite_token_idx on public.apartments (invite_token);

alter table public.buildings add column if not exists invite_token uuid not null default gen_random_uuid();
create unique index if not exists buildings_invite_token_idx on public.buildings (invite_token);

-- ===== אנשי קשר (כולל היסטוריה) =====
create table if not exists public.contacts (
  id           uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  name         text not null,
  phone        text,
  email        text,
  role         text not null default 'owner' check (role in ('owner', 'tenant', 'family')),
  is_primary   boolean not null default false,
  active       boolean not null default true,
  left_at      date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz,
  updated_by   text
);
create index if not exists contacts_apartment_idx on public.contacts (apartment_id);
drop trigger if exists contacts_touch on public.contacts;
create trigger contacts_touch before insert or update on public.contacts
  for each row execute function public.touch_row();

alter table public.contacts enable row level security;
drop policy if exists "members manage contacts" on public.contacts;
create policy "members manage contacts" on public.contacts
  for all to authenticated using (public.is_member()) with check (public.is_member());

-- ===== טפסים שדיירים שלחו (ממתינים לאישור) =====
create table if not exists public.submissions (
  id           uuid primary key default gen_random_uuid(),
  apartment_id uuid not null references public.apartments(id) on delete cascade,
  payload      jsonb not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz,
  reviewed_by  text
);
create index if not exists submissions_apartment_idx on public.submissions (apartment_id, status);

alter table public.submissions enable row level security;
drop policy if exists "members manage submissions" on public.submissions;
create policy "members manage submissions" on public.submissions
  for all to authenticated using (public.is_member()) with check (public.is_member());

-- ===== פונקציות ציבוריות לטופס הדייר (בלי התחברות) =====
-- מחזירה רק את מה שהטופס צריך: שם הבניין, מספרי דירות, ואילו פרטים חסרים. בלי שמות או טלפונים.
create or replace function public.invite_info(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a record; b record;
begin
  select * into a from apartments where invite_token = p_token;
  if found then
    select * into b from buildings where id = a.building_id;
    return jsonb_build_object(
      'mode', 'apartment',
      'building', jsonb_build_object('name', b.name, 'emoji', b.emoji, 'color', b.color),
      'apartments', jsonb_build_array(jsonb_build_object(
        'number', a.number, 'floor', a.floor,
        'needs_parking', a.parking is null or a.parking = '',
        'needs_storage', a.storage is null or a.storage = '')));
  end if;
  select * into b from buildings where invite_token = p_token;
  if found then
    return jsonb_build_object(
      'mode', 'building',
      'building', jsonb_build_object('name', b.name, 'emoji', b.emoji, 'color', b.color),
      'apartments', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'number', x.number, 'floor', x.floor,
                 'needs_parking', x.parking is null or x.parking = '',
                 'needs_storage', x.storage is null or x.storage = '')
               order by x.floor, x.number)
          from apartments x where x.building_id = b.id), '[]'::jsonb));
  end if;
  return null;
end $$;

create or replace function public.submit_invite(p_token uuid, p_number text, p_payload jsonb) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare apt_id uuid; bid uuid;
begin
  if p_payload is null or length(p_payload::text) > 8000 then
    raise exception 'invalid payload';
  end if;
  select id into apt_id from apartments where invite_token = p_token;
  if apt_id is null then
    select id into bid from buildings where invite_token = p_token;
    if bid is null then raise exception 'invalid link'; end if;
    select id into apt_id from apartments where building_id = bid and number = p_number;
    if apt_id is null then raise exception 'apartment not found'; end if;
  end if;
  if (select count(*) from submissions where apartment_id = apt_id and status = 'pending') >= 10 then
    raise exception 'too many pending submissions';
  end if;
  insert into submissions (apartment_id, payload) values (apt_id, p_payload);
  return true;
end $$;

revoke all on function public.invite_info(uuid) from public;
revoke all on function public.submit_invite(uuid, text, jsonb) from public;
grant execute on function public.invite_info(uuid) to anon, authenticated;
grant execute on function public.submit_invite(uuid, text, jsonb) to anon, authenticated;

-- ===== אישור טופס (חברי ועד בלבד) =====
-- p_replace = true: אנשי הקשר הקיימים עוברים להיסטוריה לפני הוספת החדשים.
create or replace function public.approve_submission(p_id uuid, p_replace boolean default false) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare s record; p jsonb; c jsonb; existing uuid; has_primary boolean;
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  select * into s from submissions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'submission not found'; end if;
  p := s.payload;

  update apartments set
    family_name = coalesce(nullif(trim(p ->> 'family_name'), ''), family_name),
    is_rented   = coalesce((p ->> 'is_rented')::boolean, is_rented),
    payer       = case when p ->> 'payer' in ('owner', 'tenant') then p ->> 'payer' else payer end,
    parking     = case when coalesce(parking, '') = '' then nullif(trim(p ->> 'parking'), '') else parking end,
    storage     = case when coalesce(storage, '') = '' then nullif(trim(p ->> 'storage'), '') else storage end
  where id = s.apartment_id;

  if p_replace then
    update contacts set active = false, is_primary = false, left_at = current_date
     where apartment_id = s.apartment_id and active;
  end if;

  select exists (select 1 from contacts where apartment_id = s.apartment_id and active and is_primary) into has_primary;

  for c in select * from jsonb_array_elements(coalesce(p -> 'contacts', '[]'::jsonb)) loop
    continue when coalesce(trim(c ->> 'name'), '') = '';
    existing := null;
    if coalesce(c ->> 'phone', '') <> '' then
      select id into existing from contacts
       where apartment_id = s.apartment_id and active
         and regexp_replace(phone, '\D', '', 'g') = regexp_replace(c ->> 'phone', '\D', '', 'g')
       limit 1;
    end if;
    if existing is not null then
      update contacts set name = trim(c ->> 'name'),
        email = coalesce(nullif(trim(c ->> 'email'), ''), email),
        role = case when c ->> 'role' in ('owner', 'tenant', 'family') then c ->> 'role' else role end
       where id = existing;
    else
      insert into contacts (apartment_id, name, phone, email, role, is_primary)
      values (s.apartment_id, trim(c ->> 'name'), nullif(trim(c ->> 'phone'), ''), nullif(trim(c ->> 'email'), ''),
              case when c ->> 'role' in ('owner', 'tenant', 'family') then c ->> 'role' else 'owner' end,
              not has_primary);
      has_primary := true;
    end if;
  end loop;

  update submissions set status = 'approved', reviewed_at = now(), reviewed_by = auth.jwt() ->> 'email' where id = p_id;
  return true;
end $$;

revoke all on function public.approve_submission(uuid, boolean) from public;
grant execute on function public.approve_submission(uuid, boolean) to authenticated;
