alter table public.session_branch_subjects
  add column if not exists semester smallint not null default 1;

alter table public.session_branch_subjects
  drop constraint if exists session_branch_subjects_semester_check;
alter table public.session_branch_subjects
  add constraint session_branch_subjects_semester_check
  check (semester between 1 and 12);

-- Preserve the semester used by existing classes before using the cohort's
-- current semester as a fallback for subjects that have not been taught yet.
with class_semesters as (
  select
    cs.academic_session_id as session_id,
    cs.branch_id,
    cs.subject_id,
    max(substring(c.term from '(?i)semester[[:space:]]*([0-9]{1,2})')::smallint) as semester
  from public.class_subjects cs
  join public.classes c on c.id = cs.class_id
  where c.term ~* 'semester[[:space:]]*[0-9]{1,2}'
  group by cs.academic_session_id, cs.branch_id, cs.subject_id
)
update public.session_branch_subjects sbs
set semester = coalesce(
  cs.semester,
  sb.current_semester::smallint,
  1
)
from public.session_branches sb
left join class_semesters cs
  on cs.session_id = sb.session_id
 and cs.branch_id = sb.branch_id
where sbs.session_id = sb.session_id
  and sbs.branch_id = sb.branch_id
  and sbs.semester = 1;

create or replace function public.validate_class_subject_session()
returns trigger
language plpgsql
set search_path = public
as $$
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
  if resolved_session is not null then
    select sbs.semester into curriculum_semester
    from public.session_branch_subjects sbs
    where sbs.session_id = resolved_session
      and sbs.branch_id = new.branch_id
      and sbs.subject_id = new.subject_id;

    if not found then
      raise exception 'Add this subject to the selected session and branch before assigning it to a class';
    end if;

    if resolved_term ~* 'semester[[:space:]]*[0-9]{1,2}' then
      class_semester := substring(resolved_term from '(?i)semester[[:space:]]*([0-9]{1,2})')::smallint;
      if curriculum_semester <> class_semester then
        raise exception 'This subject belongs to Semester %, but the class is Semester %', curriculum_semester, class_semester;
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists validate_class_subject_session on public.class_subjects;
create trigger validate_class_subject_session
before insert or update of class_id, branch_id, subject_id
on public.class_subjects
for each row execute function public.validate_class_subject_session();
