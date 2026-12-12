-- Make teacher assignment specific to a class subject within its session and branch.

alter table public.class_teachers
  add column if not exists is_class_lead boolean not null default false;

create unique index if not exists class_subjects_class_id_id_uq
  on public.class_subjects(class_id, id);

create table if not exists public.class_subject_teachers (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  class_subject_id uuid not null,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint class_subject_teachers_subject_teacher_key unique (class_subject_id, teacher_id),
  constraint class_subject_teachers_class_subject_fkey
    foreign key (class_id, class_subject_id)
    references public.class_subjects(class_id, id)
    on delete cascade
);

create index if not exists class_subject_teachers_teacher_class_idx
  on public.class_subject_teachers(teacher_id, class_id);

alter table public.class_subject_teachers enable row level security;
revoke all on public.class_subject_teachers from anon;
grant select, insert, update, delete on public.class_subject_teachers to authenticated;

create or replace function private.class_subject_teacher_assignment_is_valid(
  target_class uuid,
  target_class_subject uuid,
  target_teacher uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.classes c
    join public.branches b on b.id = c.branch_id
    join public.class_subjects cs on cs.class_id = c.id and cs.id = target_class_subject
    join public.profiles teacher on teacher.id = target_teacher
    join public.campus_enrollments enrollment
      on enrollment.user_id = teacher.id
     and enrollment.campus_id = b.campus_id
     and enrollment.status::text = 'active'
    where c.id = target_class
      and not c.is_archived
      and b.is_active
      and cs.branch_id = c.branch_id
      and (cs.academic_session_id is null or cs.academic_session_id = c.academic_session_id)
      and teacher.role::text = 'teacher'
      and teacher.account_status::text = 'active'
  )
$function$;

create or replace function private.class_teacher_assignment_is_valid(
  target_class uuid,
  target_teacher uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.classes c
    join public.branches b on b.id = c.branch_id
    join public.profiles teacher on teacher.id = target_teacher
    join public.campus_enrollments enrollment
      on enrollment.user_id = teacher.id
     and enrollment.campus_id = b.campus_id
     and enrollment.status::text = 'active'
    where c.id = target_class
      and not c.is_archived
      and b.is_active
      and teacher.role::text = 'teacher'
      and teacher.account_status::text = 'active'
  )
$function$;

revoke all on function private.class_subject_teacher_assignment_is_valid(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.class_teacher_assignment_is_valid(uuid, uuid) from public, anon, authenticated;
grant execute on function private.class_subject_teacher_assignment_is_valid(uuid, uuid, uuid) to authenticated;
grant execute on function private.class_teacher_assignment_is_valid(uuid, uuid) to authenticated;

drop policy if exists "Admins manage class teachers" on public.class_teachers;
create policy "Admins manage class teachers"
on public.class_teachers
for all
to authenticated
using (public.is_campus_admin_for_class(class_id))
with check (
  public.is_campus_admin_for_class(class_id)
  and (select private.class_accepts_teacher_assignments(class_id))
  and (select private.class_teacher_assignment_is_valid(class_id, teacher_id))
);

drop policy if exists "Campus admins manage class subject teachers" on public.class_subject_teachers;
create policy "Campus admins manage class subject teachers"
on public.class_subject_teachers
for all
to authenticated
using (public.is_campus_admin_for_class(class_id))
with check (
  public.is_campus_admin_for_class(class_id)
  and (select private.class_accepts_teacher_assignments(class_id))
  and (select private.class_subject_teacher_assignment_is_valid(class_id, class_subject_id, teacher_id))
);

drop policy if exists "Campus members read class subject teachers" on public.class_subject_teachers;
create policy "Campus members read class subject teachers"
on public.class_subject_teachers
for select
to authenticated
using (
  teacher_id = (select auth.uid())
  or public.is_campus_admin_for_class(class_id)
  or public.teaches_class(class_id)
  or public.is_active_student_in(class_id)
);

-- Class and curriculum setup is owned by campus administrators; the old
-- branch-wide teacher path is no longer used to create classes or subjects.
drop policy if exists "Teachers attach their assigned subjects to classes" on public.class_subjects;
drop policy if exists "Admins or assigned teachers create branch classes" on public.classes;
drop policy if exists "Campus admins create branch classes" on public.classes;
create policy "Campus admins create branch classes"
on public.classes
for insert
to authenticated
with check (
  public.is_campus_admin_for(public.campus_for_branch(branch_id))
  and (select private.branch_accepts_teacher_assignments(branch_id))
);

-- Carry forward currently active branch-subject assignments to the matching class subjects.
insert into public.class_subject_teachers(class_id, class_subject_id, teacher_id, assigned_by)
select distinct cs.class_id, cs.id, bt.teacher_id, bt.assigned_by
from public.branch_teachers bt
join public.class_subjects cs
  on cs.branch_id = bt.branch_id
 and cs.subject_id = bt.subject_id
join public.classes c on c.id = cs.class_id
join public.branches b on b.id = c.branch_id and b.is_active
join public.profiles teacher on teacher.id = bt.teacher_id
where not c.is_archived
  and teacher.role::text = 'teacher'
  and teacher.account_status::text = 'active'
  and (cs.academic_session_id is null or cs.academic_session_id = c.academic_session_id)
on conflict (class_subject_id, teacher_id) do nothing;

-- Existing links without a matching subject assignment are explicit class-level leads.
update public.class_teachers ct
set is_class_lead = not exists (
  select 1
  from public.class_subject_teachers cst
  where cst.class_id = ct.class_id and cst.teacher_id = ct.teacher_id
);

create or replace function public.teaches_class(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.class_teachers ct
    join public.profiles teacher on teacher.id = ct.teacher_id
    where ct.class_id = target
      and ct.teacher_id = (select auth.uid())
      and teacher.role::text = 'teacher'
      and teacher.account_status::text = 'active'
  )
$function$;

create or replace function public.teaches_class_direct(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.class_teachers ct
    join public.profiles teacher on teacher.id = ct.teacher_id
    where ct.class_id = target
      and ct.teacher_id = (select auth.uid())
      and ct.is_class_lead
      and teacher.role::text = 'teacher'
      and teacher.account_status::text = 'active'
  )
$function$;

create or replace function public.teaches_class_subject(target_class uuid, target_subject uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select public.teaches_class_direct(target_class)
    or exists (
      select 1
      from public.class_subject_teachers cst
      join public.profiles teacher on teacher.id = cst.teacher_id
      where cst.class_id = target_class
        and cst.class_subject_id = target_subject
        and cst.teacher_id = (select auth.uid())
        and teacher.role::text = 'teacher'
        and teacher.account_status::text = 'active'
    )
$function$;

create or replace function private.sync_class_teacher_after_subject_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    insert into public.class_teachers(class_id, teacher_id, added_by, is_class_lead)
    values (new.class_id, new.teacher_id, new.assigned_by, false)
    on conflict (class_id, teacher_id) do nothing;
    return new;
  end if;

  if not exists (
       select 1 from public.class_subject_teachers cst
       where cst.class_id = old.class_id and cst.teacher_id = old.teacher_id
     )
     and not exists (
       select 1 from public.class_teachers ct
       where ct.class_id = old.class_id and ct.teacher_id = old.teacher_id and ct.is_class_lead
     ) then
    delete from public.class_teachers ct
    where ct.class_id = old.class_id and ct.teacher_id = old.teacher_id;
  end if;
  return old;
end
$function$;

revoke all on function private.sync_class_teacher_after_subject_assignment() from public, anon, authenticated;
drop trigger if exists sync_class_teacher_after_subject_assignment on public.class_subject_teachers;
create trigger sync_class_teacher_after_subject_assignment
after insert or delete on public.class_subject_teachers
for each row execute function private.sync_class_teacher_after_subject_assignment();

-- Keep the compatibility class-teacher list in step with explicit subject links.
insert into public.class_teachers(class_id, teacher_id, added_by, is_class_lead)
select distinct cst.class_id, cst.teacher_id, cst.assigned_by, false
from public.class_subject_teachers cst
on conflict (class_id, teacher_id) do nothing;

-- Restrict the student teacher-rating list to teachers genuinely linked to that class.
drop policy if exists "Students rate their class teachers and teachers rate students" on public.reviews;
drop policy if exists "Students rate teachers and teachers rate students" on public.reviews;
create policy "Students rate class teachers and teachers rate students"
on public.reviews
for insert
to authenticated
with check (
  reviewer_id = (select auth.uid())
  and public.account_is_active()
  and (
    (public.current_role() = 'student'
      and reviewer_role = 'student'
      and public.is_active_student_in(class_id)
      and exists (
        select 1 from public.class_teachers ct
        where ct.class_id = reviews.class_id and ct.teacher_id = reviews.subject_id
      ))
    or
    (public.current_role() = 'teacher'
      and reviewer_role = 'teacher'
      and public.teaches_class(class_id)
      and exists (
        select 1 from public.class_memberships cm
        where cm.class_id = reviews.class_id
          and cm.student_id = reviews.subject_id
          and cm.status::text = 'active'
      ))
  )
);

-- Archived classes and branches revoke both explicit subjects and class-wide access.
create or replace function private.clear_teacher_links_for_archived_branch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.is_active and not new.is_active then
    delete from public.class_subject_teachers cst
    using public.classes c
    where cst.class_id = c.id and c.branch_id = new.id;

    delete from public.class_teachers ct
    using public.classes c
    where ct.class_id = c.id and c.branch_id = new.id;

    delete from public.branch_teachers bt where bt.branch_id = new.id;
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
    delete from public.class_subject_teachers cst where cst.class_id = new.id;
    delete from public.class_teachers ct where ct.class_id = new.id;
  end if;
  return new;
end
$function$;

-- Remove now-inactive rows retained by older branch-wide assignment flows.
delete from public.class_subject_teachers cst
using public.classes c
left join public.branches b on b.id = c.branch_id
where cst.class_id = c.id
  and (c.is_archived or (c.branch_id is not null and not coalesce(b.is_active, false)));

delete from public.class_teachers ct
using public.classes c
left join public.branches b on b.id = c.branch_id
where ct.class_id = c.id
  and (c.is_archived or (c.branch_id is not null and not coalesce(b.is_active, false)));
