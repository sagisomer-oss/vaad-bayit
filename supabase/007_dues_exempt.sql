-- ועד בית — עדכון 007: דירה פטורה מדמי ועד
-- מריצים פעם אחת ב-Supabase: SQL Editor ← New query ← הדבקה ← Run.

alter table public.apartments add column if not exists dues_exempt   boolean not null default false;
alter table public.apartments add column if not exists exempt_reason text;

-- טופס הדייר: דירה פטורה לא נשאלת על הסדר תשלום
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
        'needs_storage', a.storage is null or a.storage = '',
        'exempt', a.dues_exempt)));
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
                 'needs_storage', x.storage is null or x.storage = '',
                 'exempt', x.dues_exempt)
               order by x.floor, x.number)
          from apartments x where x.building_id = b.id), '[]'::jsonb));
  end if;
  return null;
end $$;


