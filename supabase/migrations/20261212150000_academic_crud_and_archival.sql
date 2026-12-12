-- Safe campus-admin editing and removal across the academic hierarchy.

drop policy if exists "Campus admins manage session branch links" on public.session_branches;
create policy "Campus admins manage session branch links"
on public.session_branches
for all to authenticated
using (public.is_campus_admin_for(campus_id))
with check (public.is_campus_admin_for(campus_id));

drop policy if exists "Campus admins update classes" on public.classes;
create policy "Campus admins update classes"
on public.classes
for update to authenticated
using (public.is_campus_admin_for(public.campus_for_branch(branch_id)))
with check (public.is_campus_admin_for(public.campus_for_branch(branch_id)));

create or replace function private.guard_class_semester_change()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  requested_semester smallint;
begin
  if new.term is not distinct from old.term then
    return new;
  end if;
  if new.term ~* '^semester[[:space:]]*[0-9]{1,2}$' then
    requested_semester := substring(new.term from '(?i)^semester[[:space:]]*([0-9]{1,2})$')::smallint;
    if requested_semester not between 1 and 12 then
      raise exception 'Choose a semester from 1 to 12';
    end if;
    if exists (
      select 1 from public.class_subjects cs
      where cs.class_id = old.id and cs.semester is distinct from requested_semester
    ) then
      raise exception 'Update this class subject set to the same semester before changing the class semester';
    end if;
  elsif coalesce(btrim(new.term), '') <> '' then
    raise exception 'Use a semester label such as Semester 1';
  end if;
  return new;
end;
$function$;
revoke all on function private.guard_class_semester_change() from public, anon, authenticated;
drop trigger if exists guard_class_semester_change on public.classes;
create trigger guard_class_semester_change
before update of term on public.classes
for each row execute function private.guard_class_semester_change();

create or replace function public.update_session_branch_subject(
  p_session_id uuid,
  p_branch_id uuid,
  p_subject_id uuid,
  p_name text,
  p_code text,
  p_semester smallint
)
returns public.session_branch_subjects
language plpgsql
security definer
set search_path = ''
as $function$
declare
  target_campus uuid;
  normalized_code text := upper(btrim(p_code));
  updated_row public.session_branch_subjects;
begin
  if p_semester is null or p_semester not between 1 and 12 then
    raise exception 'Choose a semester from 1 to 12';
  end if;

  select s.campus_id into target_campus
  from public.academic_sessions s
  join public.session_branches sb on sb.session_id = s.id and sb.campus_id = s.campus_id
  where s.id = p_session_id and sb.branch_id = p_branch_id;

  if target_campus is null or not public.is_campus_admin_for(target_campus) then
    raise exception 'You cannot edit this academic batch curriculum';
  end if;
  if coalesce(btrim(p_name), '') = '' or coalesce(normalized_code, '') = '' then
    raise exception 'Subject name and code are required';
  end if;
  if exists (
    select 1 from public.subjects s
    where s.branch_id = p_branch_id and upper(s.code) = normalized_code and s.id <> p_subject_id
  ) then
    raise exception 'That subject code is already used in this branch';
  end if;
  if not exists (
    select 1 from public.session_branch_subjects sbs
    where sbs.session_id = p_session_id and sbs.branch_id = p_branch_id and sbs.subject_id = p_subject_id
  ) then
    raise exception 'This subject is not part of the selected batch and branch';
  end if;
  if exists (
    select 1
    from public.class_subjects cs
    join public.classes c on c.id = cs.class_id
    where cs.academic_session_id = p_session_id
      and cs.branch_id = p_branch_id
      and cs.subject_id = p_subject_id
      and c.term ~* '^semester[[:space:]]*[0-9]{1,2}$'
      and substring(c.term from '(?i)^semester[[:space:]]*([0-9]{1,2})$')::smallint <> p_semester
  ) then
    raise exception 'This subject is already used by a class in another semester. Archive or update that class first.';
  end if;

  update public.subjects
  set name = btrim(p_name), code = normalized_code
  where id = p_subject_id and branch_id = p_branch_id;

  update public.session_branch_subjects
  set semester = p_semester
  where session_id = p_session_id and branch_id = p_branch_id and subject_id = p_subject_id
  returning * into updated_row;

  update public.class_subjects
  set semester = p_semester
  where academic_session_id = p_session_id and branch_id = p_branch_id and subject_id = p_subject_id;

  return updated_row;
end;
$function$;

revoke all on function public.update_session_branch_subject(uuid, uuid, uuid, text, text, smallint) from public, anon;
grant execute on function public.update_session_branch_subject(uuid, uuid, uuid, text, text, smallint) to authenticated;

-- Detach a class subject without losing the class resources and attendance
-- history that were previously published against it.
create or replace function public.remove_class_subject(
  p_class_id uuid,
  p_class_subject_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  linked_class uuid;
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in as a campus administrator to remove a class subject';
  end if;

  select cs.class_id into linked_class
  from public.class_subjects cs
  where cs.id = p_class_subject_id
  for update;

  if linked_class is null or linked_class <> p_class_id then
    raise exception 'This subject is not linked to the selected class';
  end if;
  if not public.is_campus_admin_for_class(linked_class) then
    raise exception 'Only this campus administrator can remove the class subject';
  end if;

  -- Preserve learning material, assignment, syllabus and attendance records
  -- as class-wide records; remove the subject-specific weekly routine.
  update public.syllabus_units set class_subject_id = null
  where class_id = linked_class and class_subject_id = p_class_subject_id;
  update public.assignments set class_subject_id = null
  where class_id = linked_class and class_subject_id = p_class_subject_id;
  update public.materials set class_subject_id = null
  where class_id = linked_class and class_subject_id = p_class_subject_id;
  update public.attendance_sessions set class_subject_id = null
  where class_id = linked_class and class_subject_id = p_class_subject_id;
  delete from public.class_routines
  where class_id = linked_class and class_subject_id = p_class_subject_id;
  delete from public.class_subjects
  where class_id = linked_class and id = p_class_subject_id;
end;
$function$;

revoke all on function public.remove_class_subject(uuid, uuid) from public, anon;
grant execute on function public.remove_class_subject(uuid, uuid) to authenticated;
