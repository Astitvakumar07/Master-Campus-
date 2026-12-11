-- auth.users.role is the Postgres role (usually "authenticated"), not the
-- campus role. Read the requested campus role from signup metadata instead.
create or replace function public.enroll_signup_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  campus_row public.campuses;
  branch_value uuid;
  session_value uuid;
  generated_code text;
  requested_role text;
begin
  requested_role := coalesce(new.raw_user_meta_data->>'requested_role', '');
  if requested_role not in ('student', 'teacher') then
    return new;
  end if;

  select * into campus_row
  from public.campuses
  where upper(campus_code) = upper(coalesce(new.raw_user_meta_data->>'campus_code', ''))
    and is_active;

  if not found then
    if nullif(trim(coalesce(new.raw_user_meta_data->>'campus_code', '')), '') is null then
      return new;
    end if;
    raise exception 'Campus ID was not found or is inactive';
  end if;

  if new.raw_user_meta_data->>'branch_id' is not null then
    select id into branch_value
    from public.branches
    where id = (new.raw_user_meta_data->>'branch_id')::uuid
      and campus_id = campus_row.id and is_active;
    if branch_value is null then
      raise exception 'Selected branch does not belong to this campus';
    end if;
  end if;

  if new.raw_user_meta_data->>'session_id' is not null then
    select id into session_value
    from public.academic_sessions
    where id = (new.raw_user_meta_data->>'session_id')::uuid
      and campus_id = campus_row.id and is_active;
    if session_value is null then
      raise exception 'Selected session does not belong to this campus';
    end if;
  end if;

  if requested_role = 'student' then
    generated_code := campus_row.campus_code || '-' || lpad(nextval('public.campus_student_code_seq')::text, 6, '0');
    insert into public.campus_enrollments(campus_id, user_id, branch_id, session_id, student_code, status)
    values(campus_row.id, new.id, branch_value, session_value, generated_code, 'pending');
    update public.profiles
    set campus_id = generated_code, account_status = 'pending'
    where id = new.id;
  else
    insert into public.campus_enrollments(campus_id, user_id, branch_id, session_id, status)
    values(campus_row.id, new.id, branch_value, session_value, 'pending');
    update public.profiles
    set account_status = 'pending'
    where id = new.id;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_enroll on auth.users;
create trigger on_auth_user_enroll
after insert on auth.users
for each row execute function public.enroll_signup_user();
