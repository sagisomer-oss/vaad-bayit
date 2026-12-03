-- ועד בית — עדכון 006: הסדר תשלום לכל דירה (אמצעי, תדירות, הוראת קבע) ותדירויות מותרות לבניין
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.

-- ===== תדירויות מותרות לבניין (במקום תדירות אחת) =====
alter table public.buildings add column if not exists allowed_frequencies text[];
update public.buildings set allowed_frequencies =
  case billing_frequency when 'flexible' then array['monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual']
                         else array[billing_frequency] end
 where allowed_frequencies is null;
alter table public.buildings alter column allowed_frequencies set default array['monthly'];
alter table public.buildings alter column allowed_frequencies set not null;

-- ===== הסדר התשלום של הדירה =====
alter table public.apartments add column if not exists pay_frequency text;
alter table public.apartments add column if not exists so_day int;     -- יום בחודש שבו יורדת הוראת הקבע
alter table public.apartments add column if not exists so_end date;    -- מתי הוראת הקבע מסתיימת (ריק = ללא סיום)
alter table public.apartments drop constraint if exists apartments_pay_frequency_check;
alter table public.apartments add constraint apartments_pay_frequency_check
  check (pay_frequency is null or pay_frequency in ('monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual'));
alter table public.apartments drop constraint if exists apartments_so_day_check;
alter table public.apartments add constraint apartments_so_day_check check (so_day is null or so_day between 1 and 31);

-- ===== טופס הדייר מציג את אפשרויות התשלום של הבניין =====
create or replace function public.invite_info(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a record; b record;
begin
  select * into a from apartments where invite_token = p_token;
  if found then
    select * into b from buildings where id = a.building_id;
    return jsonb_build_object(
      'mode', 'apartment',
      'building', jsonb_build_object('name', b.name, 'emoji', b.emoji, 'color', b.color,
        'payment_methods', b.payment_methods, 'allowed_frequencies', b.allowed_frequencies,
        'bank_name', b.bank_name, 'bank_branch', b.bank_branch, 'bank_account', b.bank_account,
        'bank_holder', b.bank_holder, 'bit_phone', b.bit_phone),
      'apartments', jsonb_build_array(jsonb_build_object(
        'number', a.number, 'floor', a.floor,
        'needs_parking', a.parking is null or a.parking = '',
        'needs_storage', a.storage is null or a.storage = '')));
  end if;
  select * into b from buildings where invite_token = p_token;
  if found then
    return jsonb_build_object(
      'mode', 'building',
      'building', jsonb_build_object('name', b.name, 'emoji', b.emoji, 'color', b.color,
        'payment_methods', b.payment_methods, 'allowed_frequencies', b.allowed_frequencies,
        'bank_name', b.bank_name, 'bank_branch', b.bank_branch, 'bank_account', b.bank_account,
        'bank_holder', b.bank_holder, 'bit_phone', b.bit_phone),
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


-- ===== אישור טופס מחיל גם את הסדר התשלום =====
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
    storage     = case when coalesce(storage, '') = '' then nullif(trim(p ->> 'storage'), '') else storage end,
    preferred_method = coalesce(nullif(p -> 'plan' ->> 'method', ''), preferred_method),
    pay_frequency    = case when p -> 'plan' ->> 'frequency' in ('monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual')
                            then p -> 'plan' ->> 'frequency' else pay_frequency end,
    so_day = case when p -> 'plan' ? 'method' then
               case when p -> 'plan' ->> 'method' = 'standing' then nullif(p -> 'plan' ->> 'so_day', '')::int else null end
             else so_day end,
    so_end = case when p -> 'plan' ? 'method' then
               case when p -> 'plan' ->> 'method' = 'standing' then nullif(p -> 'plan' ->> 'so_end', '')::date else null end
             else so_end end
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

