-- ועד בית — עדכון 008: הוראת קבע כשאלה נפרדת (כן/לא), ושליחת טופס לדייר עם הפרטים הקיימים
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.

alter table public.apartments add column if not exists standing_order boolean not null default false;
alter table public.apartments add column if not exists invite_prefill boolean not null default false;

-- "הוראת קבע" כבר לא אמצעי תשלום נפרד: מעבירים להעברה בנקאית + הוראת קבע
update public.apartments set standing_order = true, preferred_method = 'bank' where preferred_method = 'standing';
update public.buildings
   set payment_methods = (select array_agg(distinct m) from unnest(array_replace(payment_methods, 'standing', 'bank')) m)
 where 'standing' = any(payment_methods);

-- ===== מה טופס הדייר מקבל =====
-- בקישור אישי עם "פרטים קיימים" (invite_prefill) מוחזרים גם הפרטים הנוכחיים של הדירה בלבד.
create or replace function public.invite_info(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a record; b record; bj jsonb;
begin
  select * into a from apartments where invite_token = p_token;
  if found then
    select * into b from buildings where id = a.building_id;
  else
    select * into b from buildings where invite_token = p_token;
    if not found then return null; end if;
  end if;
  bj := jsonb_build_object('name', b.name, 'emoji', b.emoji, 'color', b.color,
        'payment_methods', b.payment_methods, 'allowed_frequencies', b.allowed_frequencies,
        'bank_name', b.bank_name, 'bank_branch', b.bank_branch, 'bank_account', b.bank_account,
        'bank_holder', b.bank_holder, 'bit_phone', b.bit_phone);
  if a.id is not null then
    return jsonb_build_object(
      'mode', 'apartment', 'building', bj,
      'apartments', jsonb_build_array(jsonb_build_object(
        'number', a.number, 'floor', a.floor,
        'needs_parking', coalesce(a.parking, '') = '', 'needs_storage', coalesce(a.storage, '') = '',
        'exempt', a.dues_exempt)),
      'current', case when a.invite_prefill then jsonb_build_object(
        'family_name', a.family_name, 'is_rented', a.is_rented, 'parking', a.parking, 'storage', a.storage,
        'plan', jsonb_build_object('method', a.preferred_method, 'frequency', a.pay_frequency,
                                   'standing', a.standing_order, 'so_day', a.so_day, 'so_end', a.so_end),
        'contacts', coalesce((select jsonb_agg(jsonb_build_object('name', c.name, 'phone', c.phone, 'email', c.email, 'role', c.role)
                                               order by c.is_primary desc, c.created_at)
                                from contacts c where c.apartment_id = a.id and c.active), '[]'::jsonb))
      else null end);
  end if;
  return jsonb_build_object(
    'mode', 'building', 'building', bj,
    'apartments', coalesce((
      select jsonb_agg(jsonb_build_object(
               'number', x.number, 'floor', x.floor,
               'needs_parking', coalesce(x.parking, '') = '', 'needs_storage', coalesce(x.storage, '') = '',
               'exempt', x.dues_exempt) order by x.floor, x.number)
        from apartments x where x.building_id = b.id), '[]'::jsonb));
end $$;

-- ===== אישור טופס =====
-- טופס "עדכון" (עם פרטים קיימים) מחליף את התמונה: אנשי קשר שהדייר הוריד עוברים להיסטוריה.
create or replace function public.approve_submission(p_id uuid, p_replace boolean default false) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare s record; p jsonb; pl jsonb; c jsonb; existing uuid; has_primary boolean; upd boolean; so boolean; phones text[];
begin
  if not public.is_member() then raise exception 'not allowed'; end if;
  select * into s from submissions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'submission not found'; end if;
  p  := s.payload;
  pl := coalesce(p -> 'plan', '{}'::jsonb);
  upd := coalesce(p ->> 'mode', '') = 'update';
  so := coalesce((pl ->> 'standing')::boolean, false) or pl ->> 'method' = 'standing';

  update apartments set
    family_name = coalesce(nullif(trim(p ->> 'family_name'), ''), family_name),
    is_rented   = coalesce((p ->> 'is_rented')::boolean, is_rented),
    parking = case when upd and p ? 'parking' then nullif(trim(p ->> 'parking'), '')
                   when coalesce(parking, '') = '' then nullif(trim(p ->> 'parking'), '') else parking end,
    storage = case when upd and p ? 'storage' then nullif(trim(p ->> 'storage'), '')
                   when coalesce(storage, '') = '' then nullif(trim(p ->> 'storage'), '') else storage end,
    preferred_method = case when pl ->> 'method' = 'standing' then 'bank'
                            else coalesce(nullif(pl ->> 'method', ''), preferred_method) end,
    pay_frequency = case when pl ->> 'frequency' in ('monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual')
                         then pl ->> 'frequency' else pay_frequency end,
    standing_order = case when pl ? 'method' then so else standing_order end,
    so_day = case when pl ? 'method' then case when so then nullif(pl ->> 'so_day', '')::int else null end else so_day end,
    so_end = case when pl ? 'method' then case when so then nullif(pl ->> 'so_end', '')::date else null end else so_end end,
    invite_prefill = false
  where id = s.apartment_id;

  if p_replace then
    update contacts set active = false, is_primary = false, left_at = current_date
     where apartment_id = s.apartment_id and active;
  elsif upd then
    select array_agg(regexp_replace(x ->> 'phone', '\D', '', 'g')) into phones
      from jsonb_array_elements(coalesce(p -> 'contacts', '[]'::jsonb)) x
     where coalesce(x ->> 'phone', '') <> '';
    update contacts set active = false, is_primary = false, left_at = current_date
     where apartment_id = s.apartment_id and active
       and (phone is null or not (regexp_replace(phone, '\D', '', 'g') = any (coalesce(phones, '{}'::text[]))));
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
        email = case when upd then nullif(trim(c ->> 'email'), '') else coalesce(nullif(trim(c ->> 'email'), ''), email) end,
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
