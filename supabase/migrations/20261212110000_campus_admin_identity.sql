create or replace function public.update_my_campus_identity(p_name text, p_address text default null)
returns public.campuses
language plpgsql
security definer
set search_path = public
as $$
declare
  target_campus uuid;
  cleaned_name text := btrim(coalesce(p_name, ''));
  updated_campus public.campuses;
begin
  if public.current_role() is distinct from 'admin'::public.campus_role
     or not public.account_is_active() then
    raise exception 'Only an active campus administrator can update campus details';
  end if;

  if cleaned_name = '' or length(cleaned_name) > 120 then
    raise exception 'Campus name must contain 1 to 120 characters';
  end if;

  target_campus := public.my_campus_id();
  if target_campus is null or not public.is_campus_admin_for(target_campus) then
    raise exception 'Your account is not assigned to a campus';
  end if;

  update public.campuses c
     set name = cleaned_name,
         address = nullif(btrim(coalesce(p_address, '')), '')
   where c.id = target_campus
   returning c.* into updated_campus;

  if not found then
    raise exception 'Campus record could not be updated';
  end if;

  return updated_campus;
end;
$$;

revoke all on function public.update_my_campus_identity(text, text) from public, anon, authenticated;
grant execute on function public.update_my_campus_identity(text, text) to authenticated;
