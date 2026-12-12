-- Keep semester, subject assignment, teacher access, and class creation on the
-- same session + branch + class-subject records.

alter table public.class_subjects
  add column if not exists semester smallint;

update public.class_subjects cs
set semester = sbs.semester
from public.classes c
join public.session_branch_subjects sbs
  on sbs.session_id = c.academic_session_id
 and sbs.branch_id = c.branch_id
where cs.class_id = c.id
  and cs.branch_id = c.branch_id
  and cs.subject_id = sbs.subject_id
  and cs.semester is distinct from sbs.semester;

alter table public.class_subjects
  drop constraint if exists class_subjects_semester_check;
alter table public.class_subjects
  add constraint class_subjects_semester_check
  check (semester is null or semester between 1 and 12);

create or replace function public.validate_class_subject_session()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  resolved_session uuid;
  resolved_term text;
  class_semester smallint;
  curriculum_semester smallint;
begin
  select c.academic_session_id, c.term
    into resolved_session, resolved_term
  from public.classes c
  where c.id = new.class_id and c.branch_id = new.branch_id;

  if not found then
    raise exception 'The subject must belong to the class branch';
  end if;

  new.academic_session_id := resolved_session;
  class_semester := nullif(substring(coalesce(resolved_term, '') from '(?i)^semester[[:space:]]*([0-9]{1,2})$'), '')::smallint;

  if resolved_session is not null then
    select sbs.semester into curriculum_semester
    from public.session_branch_subjects sbs
    where sbs.session_id = resolved_session
      and sbs.branch_id = new.branch_id
      and sbs.subject_id = new.subject_id;

    if not found then
      raise exception 'Add this subject to the selected session and branch before assigning it to a class';
    end if;

    if class_semester is not null and curriculum_semester <> class_semester then
      raise exception 'This subject belongs to Semester %, but the class is Semester %', curriculum_semester, class_semester;
    end if;

    new.semester := curriculum_semester;
  else
    new.semester := class_semester;
  end if;

  return new;
end;
$function$;

-- Revalidate existing class-subject rows through the same semester resolver.
update public.class_subjects cs
set academic_session_id = c.academic_session_id,
    semester = sbs.semester
from public.classes c
join public.session_branch_subjects sbs
  on sbs.session_id = c.academic_session_id
 and sbs.branch_id = c.branch_id
where cs.class_id = c.id
  and cs.branch_id = c.branch_id
  and cs.subject_id = sbs.subject_id;

create or replace function public.create_campus_class(p_class_data jsonb, p_subject_ids uuid[])
returns public.classes
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := (select auth.uid());
  target_branch uuid := nullif(p_class_data->>'branch_id', '')::uuid;
  target_session uuid := nullif(p_class_data->>'academic_session_id', '')::uuid;
  target_campus uuid;
  target_semester smallint;
  target_subject uuid;
  target_term text := nullif(btrim(p_class_data->>'term'), '');
  created_class public.classes;
begin
  if actor_id is null then
    raise exception 'Sign in as a campus admin to create a class';
  end if;

  target_semester := nullif(substring(coalesce(target_term, '') from '(?i)^semester[[:space:]]*([0-9]{1,2})$'), '')::smallint;
  if target_semester is null or target_semester not between 1 and 12 then
    raise exception 'Choose a valid semester from the selected branch curriculum';
  end if;

  select b.campus_id into target_campus
  from public.branches b
  where b.id = target_branch and b.is_active;
  if target_campus is null then
    raise exception 'Selected branch is not active or has no campus';
  end if;

  if not (
    public.is_platform_admin()
    or exists (
      select 1 from public.campus_admins ca
      join public.profiles p on p.id = ca.user_id
      where ca.campus_id = target_campus
        and ca.user_id = actor_id
        and p.role::text = 'admin'
        and p.account_status::text = 'active'
    )
  ) then
    raise exception 'Your admin account is not assigned to the selected branch campus';
  end if;

  if not exists (
    select 1
    from public.session_branches sb
    join public.academic_sessions s on s.id = sb.session_id and s.campus_id = sb.campus_id
    where sb.campus_id = target_campus
      and sb.branch_id = target_branch
      and sb.session_id = target_session
      and s.is_active
  ) then
    raise exception 'Select an active academic session linked to this branch';
  end if;

  if coalesce(cardinality(p_subject_ids), 0) = 0 then
    raise exception 'Select at least one subject for this class';
  end if;

  foreach target_subject in array p_subject_ids loop
    if not exists (
      select 1
      from public.session_branch_subjects sbs
      join public.subjects subject on subject.id = sbs.subject_id and subject.branch_id = sbs.branch_id
      where sbs.campus_id = target_campus
        and sbs.session_id = target_session
        and sbs.branch_id = target_branch
        and sbs.subject_id = target_subject
        and sbs.semester = target_semester
    ) then
      raise exception 'Every class subject must be in this session, branch, and semester curriculum';
    end if;
  end loop;

  insert into public.classes(code, name, department, course_level, term, description, branch_id, academic_session_id, created_by)
  values (
    upper(btrim(p_class_data->>'code')),
    btrim(p_class_data->>'name'),
    coalesce(nullif(btrim(p_class_data->>'department'), ''), ''),
    nullif(btrim(p_class_data->>'course_level'), ''),
    target_term,
    nullif(btrim(p_class_data->>'description'), ''),
    target_branch,
    target_session,
    actor_id
  ) returning * into created_class;

  foreach target_subject in array p_subject_ids loop
    insert into public.class_subjects(class_id, branch_id, subject_id, academic_session_id, semester)
    values (created_class.id, target_branch, target_subject, target_session, target_semester)
    on conflict (class_id, subject_id) do nothing;
  end loop;

  -- Teachers are linked only later, by the exact class-subject assignment flow.
  return created_class;
end;
$function$;

revoke all on function public.create_campus_class(jsonb, uuid[]) from public, anon;
grant execute on function public.create_campus_class(jsonb, uuid[]) to authenticated;

-- class_teachers is now only a compatibility index maintained by the
-- class_subject_teachers trigger. Remove stale class-wide grants and prevent
-- future broad assignments through the old table/API.
update public.class_teachers set is_class_lead = false where is_class_lead;
delete from public.class_teachers ct
where not exists (
  select 1 from public.class_subject_teachers cst
  where cst.class_id = ct.class_id and cst.teacher_id = ct.teacher_id
);

drop policy if exists "Admins manage class teachers" on public.class_teachers;
drop policy if exists "Verified creator links self on legacy classes" on public.class_teachers;
drop policy if exists "Class staff see teaching assignments" on public.class_teachers;
create policy "Campus members read teaching assignments"
on public.class_teachers
for select to authenticated
using (
  teacher_id = (select auth.uid())
  or public.is_campus_admin_for_class(class_id)
  or public.is_active_student_in(class_id)
);
revoke insert, update, delete on public.class_teachers from anon, authenticated;
grant select on public.class_teachers to authenticated;

-- The old branch-wide assignment table is kept only as historical data. It is
-- no longer an authorization or write path in this app.
drop policy if exists "Campus sees relevant branch subject assignments" on public.branch_teachers;
drop policy if exists "Admins manage branch teacher assignments" on public.branch_teachers;
revoke all on public.branch_teachers from anon, authenticated;

-- A redundant index was added while introducing the composite class-subject FK;
-- the existing unique constraint already supports that reference.
drop index if exists public.class_subjects_class_id_id_uq;

-- Preserve access to older class-wide learning records while directing all new
-- teacher writes through the exact assigned class subject.
drop policy if exists "Enrolled students and assigned subject teachers read syllabus" on public.syllabus_units;
drop policy if exists "Assigned subject teachers manage syllabus" on public.syllabus_units;
drop policy if exists "Class teachers manage syllabus" on public.syllabus_units;
create policy "Class members and assigned teachers read syllabus"
on public.syllabus_units for select to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or public.is_active_student_in(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers add subject syllabus"
on public.syllabus_units for insert to authenticated
with check (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers update syllabus"
on public.syllabus_units for update to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
)
with check (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers delete syllabus"
on public.syllabus_units for delete to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);

drop policy if exists "Class members and assigned subject teachers read assignments" on public.assignments;
drop policy if exists "Assigned subject teachers manage assignments" on public.assignments;
drop policy if exists "Class teachers manage assignments" on public.assignments;
create policy "Class members and assigned teachers read assignments"
on public.assignments for select to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or public.is_active_student_in(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers add subject assignments"
on public.assignments for insert to authenticated
with check (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers update assignments"
on public.assignments for update to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
)
with check (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers delete assignments"
on public.assignments for delete to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);

drop policy if exists "Enrolled class and assigned teachers read materials" on public.materials;
drop policy if exists "Assigned subject teachers manage materials" on public.materials;
drop policy if exists "Class teachers manage materials" on public.materials;
create policy "Class members and assigned teachers read materials"
on public.materials for select to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or public.is_active_student_in(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers add subject materials"
on public.materials for insert to authenticated
with check (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers update materials"
on public.materials for update to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
)
with check (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers delete materials"
on public.materials for delete to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);

-- Older assignment submissions remain reviewable by current class teachers;
-- subject-scoped assignments stay limited to that exact subject's teachers.
drop policy if exists "Students and assigned subject staff read submissions" on public.submissions;
drop policy if exists "Students and class staff read submissions" on public.submissions;
drop policy if exists "Students update own submission and assigned teachers grade" on public.submissions;
drop policy if exists "Students update own submission and teachers grade" on public.submissions;
drop policy if exists "Students update own submission and assigned teachers grade" on public.submissions;
create policy "Students and assigned teachers read submissions"
on public.submissions for select to authenticated
using (
  student_id = (select auth.uid())
  or public.is_platform_admin()
  or exists (
    select 1 from public.assignments a
    where a.id = submissions.assignment_id
      and (
        public.is_campus_admin_for_class(a.class_id)
        or (a.class_subject_id is null and public.teaches_class(a.class_id))
        or (a.class_subject_id is not null and public.teaches_class_subject(a.class_id, a.class_subject_id))
      )
  )
);
create policy "Students update own submission and assigned teachers grade"
on public.submissions for update to authenticated
using (
  student_id = (select auth.uid())
  or public.is_platform_admin()
  or exists (
    select 1 from public.assignments a
    where a.id = submissions.assignment_id
      and (
        public.is_campus_admin_for_class(a.class_id)
        or (a.class_subject_id is null and public.teaches_class(a.class_id))
        or (a.class_subject_id is not null and public.teaches_class_subject(a.class_id, a.class_subject_id))
      )
  )
)
with check (
  student_id = (select auth.uid())
  or public.is_platform_admin()
  or exists (
    select 1 from public.assignments a
    where a.id = submissions.assignment_id
      and (
        public.is_campus_admin_for_class(a.class_id)
        or (a.class_subject_id is null and public.teaches_class(a.class_id))
        or (a.class_subject_id is not null and public.teaches_class_subject(a.class_id, a.class_subject_id))
      )
  )
);

-- Class routines already created without a subject remain visible to class
-- members and current staff. New routines require an exact subject assignment.
drop policy if exists "Campus reads class routines" on public.class_routines;
drop policy if exists "Assigned teachers manage their class routines" on public.class_routines;
create policy "Class members and assigned teachers read routines"
on public.class_routines for select to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or public.is_active_student_in(class_id)
  or (class_subject_id is null and public.teaches_class(class_id))
  or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
);
create policy "Assigned teachers manage routines"
on public.class_routines for all to authenticated
using (
  public.is_campus_admin_for_class(class_id)
  or (
    teacher_id = (select auth.uid())
    and (
      (class_subject_id is null and public.teaches_class(class_id))
      or (class_subject_id is not null and public.teaches_class_subject(class_id, class_subject_id))
    )
  )
)
with check (
  public.is_campus_admin_for_class(class_id)
  or (
    teacher_id = (select auth.uid())
    and created_by = (select auth.uid())
    and class_subject_id is not null
    and public.teaches_class_subject(class_id, class_subject_id)
  )
);

-- Keep old class-level object paths usable, while new uploads are checked
-- against the exact class-subject assignment encoded in the storage path.
drop policy if exists "Class members read class materials" on storage.objects;
create policy "Class members and staff read class materials"
on storage.objects for select to authenticated
using (
  bucket_id = 'class-materials'
  and name ~ '^[0-9a-fA-F-]{36}/'
  and (
    public.is_campus_admin_for_class(split_part(name, '/', 1)::uuid)
    or public.is_active_student_in(split_part(name, '/', 1)::uuid)
    or (
      name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/'
      and public.teaches_class_subject(split_part(name, '/', 1)::uuid, split_part(name, '/', 2)::uuid)
    )
    or (
      name !~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/'
      and public.teaches_class(split_part(name, '/', 1)::uuid)
    )
  )
);
drop policy if exists "Class teachers upload or delete class materials" on storage.objects;
create policy "Assigned teachers manage class material objects"
on storage.objects for all to authenticated
using (
  bucket_id = 'class-materials'
  and name ~ '^[0-9a-fA-F-]{36}/'
  and (
    public.is_campus_admin_for_class(split_part(name, '/', 1)::uuid)
    or (
      name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/'
      and public.teaches_class_subject(split_part(name, '/', 1)::uuid, split_part(name, '/', 2)::uuid)
    )
    or (
      name !~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/'
      and public.teaches_class(split_part(name, '/', 1)::uuid)
    )
  )
)
with check (
  bucket_id = 'class-materials'
  and name ~ '^[0-9a-fA-F-]{36}/'
  and (
    public.is_campus_admin_for_class(split_part(name, '/', 1)::uuid)
    or (
      name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/'
      and public.teaches_class_subject(split_part(name, '/', 1)::uuid, split_part(name, '/', 2)::uuid)
    )
  )
);

drop policy if exists "Students read their own assignment submissions and assigned teachers read class work" on storage.objects;
drop policy if exists "Students read their own assignment submissions and teachers read class work" on storage.objects;
drop policy if exists "Students read their own assignment submissions and assigned teachers read class work" on storage.objects;
create policy "Students and assigned teachers read assignment files"
on storage.objects for select to authenticated
using (
  bucket_id = 'assignment-submissions'
  and name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/'
  and (
    split_part(name, '/', 2) = (select auth.uid())::text
    or public.is_platform_admin()
    or exists (
      select 1 from public.assignments a
      where a.id = split_part(name, '/', 1)::uuid
        and (
          public.is_campus_admin_for_class(a.class_id)
          or (a.class_subject_id is null and public.teaches_class(a.class_id))
          or (a.class_subject_id is not null and public.teaches_class_subject(a.class_id, a.class_subject_id))
        )
    )
  )
);
