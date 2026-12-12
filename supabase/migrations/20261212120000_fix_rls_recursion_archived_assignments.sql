-- Break the classes <-> campus_enrollments RLS cycle and detach teachers when
-- a branch or class is archived. These helpers live outside exposed schemas.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.teacher_can_read_class_enrollment(
  target_user uuid,
  target_campus uuid,
  target_branch uuid,
  target_session uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.profiles teacher
    join public.class_teachers ct on ct.teacher_id = teacher.id
    join public.classes c on c.id = ct.class_id
    join public.branches b on b.id = c.branch_id
    join public.class_memberships cm on cm.class_id = c.id
    where teacher.id = (select auth.uid())
      and teacher.role::text = 'teacher'
      and teacher.account_status::text = 'active'
      and cm.student_id = target_user
      and cm.status::text in ('pending', 'active')
      and b.campus_id = target_campus
      and b.id = target_branch
      and c.academic_session_id = target_session
      and b.is_active
      and not c.is_archived
  )
$function$;

create or replace function private.branch_accepts_teacher_assignments(target_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select (select auth.uid()) is not null and exists (
    select 1 from public.branches b
    where b.id = target_branch and b.is_active
  )
$function$;

create or replace function private.class_accepts_teacher_assignments(target_class uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.classes c
    left join public.branches b on b.id = c.branch_id
    where c.id = target_class
      and not c.is_archived
      and (c.branch_id is null or b.is_active)
  )
$function$;

revoke all on function private.teacher_can_read_class_enrollment(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.branch_accepts_teacher_assignments(uuid) from public, anon, authenticated;
revoke all on function private.class_accepts_teacher_assignments(uuid) from public, anon, authenticated;
grant execute on function private.teacher_can_read_class_enrollment(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function private.branch_accepts_teacher_assignments(uuid) to authenticated;
grant execute on function private.class_accepts_teacher_assignments(uuid) to authenticated;

drop policy if exists "Assigned teachers view enrollment details for class students" on public.campus_enrollments;
create policy "Assigned teachers view enrollment details for class students"
on public.campus_enrollments
for select
to authenticated
using (
  (select private.teacher_can_read_class_enrollment(user_id, campus_id, branch_id, session_id))
);

drop policy if exists "Admins manage branch teacher assignments" on public.branch_teachers;
create policy "Admins manage branch teacher assignments"
on public.branch_teachers
for all
to authenticated
using (public.is_campus_admin_for(public.campus_for_branch(branch_id)))
with check (
  public.is_campus_admin_for(public.campus_for_branch(branch_id))
  and (select private.branch_accepts_teacher_assignments(branch_id))
);

drop policy if exists "Admins manage class teachers" on public.class_teachers;
create policy "Admins manage class teachers"
on public.class_teachers
for all
to authenticated
using (public.is_campus_admin_for_class(class_id))
with check (
  public.is_campus_admin_for_class(class_id)
  and (select private.class_accepts_teacher_assignments(class_id))
);

create or replace function private.clear_teacher_links_for_archived_branch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.is_active and not new.is_active then
    delete from public.class_teachers ct
    using public.classes c
    where ct.class_id = c.id
      and c.branch_id = new.id;

    delete from public.branch_teachers bt
    where bt.branch_id = new.id;
  end if;
  return new;
end
$function$;

create or replace function private.clear_teacher_links_for_archived_class()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not old.is_archived and new.is_archived then
    delete from public.class_teachers ct
    where ct.class_id = new.id;
  end if;
  return new;
end
$function$;

revoke all on function private.clear_teacher_links_for_archived_branch() from public, anon, authenticated;
revoke all on function private.clear_teacher_links_for_archived_class() from public, anon, authenticated;

drop trigger if exists clear_teacher_links_for_archived_branch on public.branches;
create trigger clear_teacher_links_for_archived_branch
after update of is_active on public.branches
for each row
when (old.is_active and not new.is_active)
execute function private.clear_teacher_links_for_archived_branch();

drop trigger if exists clear_teacher_links_for_archived_class on public.classes;
create trigger clear_teacher_links_for_archived_class
after update of is_archived on public.classes
for each row
when (not old.is_archived and new.is_archived)
execute function private.clear_teacher_links_for_archived_class();

-- Repair assignments left behind by branches/classes archived before this migration.
delete from public.class_teachers ct
using public.classes c
left join public.branches b on b.id = c.branch_id
where ct.class_id = c.id
  and (c.is_archived or (c.branch_id is not null and not coalesce(b.is_active, false)));

delete from public.branch_teachers bt
using public.branches b
where bt.branch_id = b.id and not b.is_active;
