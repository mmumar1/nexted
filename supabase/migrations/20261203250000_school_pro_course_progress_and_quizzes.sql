create table if not exists public.school_private_course_quizzes (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  module_id uuid not null unique references public.school_private_course_modules(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  questions jsonb not null check (
    case
      when jsonb_typeof(questions) = 'array'
        then jsonb_array_length(questions) between 1 and 50
      else false
    end
  ),
  pass_score integer not null default 70 check (pass_score between 1 and 100),
  revision integer not null default 1 check (revision > 0),
  status text not null default 'published' check (status in ('published', 'archived')),
  created_by uuid not null references public.profiles(id),
  updated_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.school_private_course_module_completions (
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  module_id uuid not null references public.school_private_course_modules(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (course_id, module_id, student_id)
);

create table if not exists public.school_private_course_quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  module_id uuid not null references public.school_private_course_modules(id) on delete cascade,
  quiz_id uuid not null references public.school_private_course_quizzes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  quiz_revision integer not null check (quiz_revision > 0),
  score integer not null check (score >= 0),
  total_questions integer not null check (total_questions between 1 and 50),
  passed boolean not null,
  answers jsonb not null check (jsonb_typeof(answers) = 'object'),
  questions_snapshot jsonb not null check (jsonb_typeof(questions_snapshot) = 'array'),
  attempted_at timestamptz not null default now()
);

create index if not exists idx_school_private_course_quizzes_course
  on public.school_private_course_quizzes(course_id, status, module_id);
create index if not exists idx_school_private_course_completions_student
  on public.school_private_course_module_completions(student_id, course_id, completed_at);
create index if not exists idx_school_private_course_quiz_attempts_student
  on public.school_private_course_quiz_attempts(student_id, course_id, module_id, attempted_at desc);

alter table public.school_private_course_quizzes enable row level security;
alter table public.school_private_course_module_completions enable row level security;
alter table public.school_private_course_quiz_attempts enable row level security;
revoke all on public.school_private_course_quizzes, public.school_private_course_module_completions,
  public.school_private_course_quiz_attempts from anon, authenticated;
grant all on public.school_private_course_quizzes, public.school_private_course_module_completions,
  public.school_private_course_quiz_attempts to service_role;

create or replace function public.school_private_course_student_can_interact(
  p_school_id uuid,
  p_course_id uuid,
  p_student_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.schools school
    join public.school_private_courses course
      on course.school_id = school.id
      and course.id = p_course_id
      and course.status = 'published'
    join public.school_memberships membership
      on membership.school_id = school.id
      and membership.user_id = p_student_id
      and membership.role = 'student'
      and membership.status = 'active'
    join public.school_seat_assignments seat
      on seat.school_id = school.id
      and seat.user_id = p_student_id
      and seat.role = 'student'
      and seat.status = 'active'
    join public.school_partnership_entitlements entitlement
      on entitlement.school_id = school.id
      and entitlement.plan = 'pro'
      and entitlement.status = 'active'
      and entitlement.starts_at <= now()
      and entitlement.ends_at > now()
    where school.id = p_school_id
      and school.status = 'active'
      and (
        exists (
          select 1
          from public.school_private_course_rosters direct_roster
          where direct_roster.course_id = course.id
            and direct_roster.student_id = p_student_id
            and direct_roster.status = 'active'
        )
        or exists (
          select 1
          from public.school_private_course_class_rosters class_roster
          join public.school_private_course_class_targets class_target
            on class_target.course_id = class_roster.course_id
            and class_target.class_id = class_roster.class_id
          join public.school_classes school_class
            on school_class.id = class_roster.class_id
            and school_class.school_id = school.id
            and school_class.status = 'active'
          join public.school_class_memberships class_membership
            on class_membership.class_id = school_class.id
            and class_membership.student_id = p_student_id
            and class_membership.status = 'active'
          where class_roster.course_id = course.id
            and class_roster.student_id = p_student_id
            and class_roster.class_id = school_class.id
            and class_roster.status = 'active'
        )
      )
  );
$$;

revoke all on function public.school_private_course_student_can_interact(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.school_private_course_student_can_interact(uuid, uuid, uuid) to service_role;

create or replace function public.save_school_private_course_quiz(
  p_school_id uuid,
  p_course_id uuid,
  p_module_id uuid,
  p_actor_id uuid,
  p_title text,
  p_pass_score integer,
  p_questions jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member public.school_memberships%rowtype;
  v_quiz_id uuid;
begin
  if nullif(btrim(coalesce(p_title, '')), '') is null
    or length(btrim(coalesce(p_title, ''))) > 200
    or p_pass_score is null
    or p_pass_score not between 1 and 100
    or p_questions is null
    or jsonb_typeof(p_questions) <> 'array' then
    raise exception 'Invalid school course quiz';
  end if;
  if jsonb_array_length(p_questions) not between 1 and 50 then
    raise exception 'Invalid school course quiz';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_questions) as question(value)
    where jsonb_typeof(question.value) <> 'object'
      or coalesce(question.value ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or nullif(btrim(coalesce(question.value ->> 'question', '')), '') is null
      or jsonb_typeof(question.value -> 'options') <> 'array'
      or (case
        when jsonb_typeof(question.value -> 'options') = 'array'
          then jsonb_array_length(question.value -> 'options') <> 4
        else true
      end)
      or jsonb_typeof(question.value -> 'correctAnswer') <> 'number'
      or coalesce(question.value ->> 'correctAnswer', '') !~ '^[1-4]$'
      or exists (
        select 1
        from jsonb_array_elements(
          case
            when jsonb_typeof(question.value -> 'options') = 'array' then question.value -> 'options'
            else '[]'::jsonb
          end
        ) as choice(value)
        where jsonb_typeof(choice.value) <> 'string'
          or nullif(btrim(choice.value #>> '{}'), '') is null
      )
  ) then
    raise exception 'Each quiz question needs a UUID, question, four options, and a valid correct answer';
  end if;

  if (
    select count(distinct question.value ->> 'id')
    from jsonb_array_elements(p_questions) as question(value)
  ) <> jsonb_array_length(p_questions) then
    raise exception 'Quiz question IDs must be unique';
  end if;

  perform 1 from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select * into v_member
  from public.school_memberships
  where school_id = p_school_id and user_id = p_actor_id
    and status = 'active' and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_member.role = 'teacher' and not exists (
    select 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = p_actor_id
      and role = 'teacher' and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and plan = 'pro' and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active School Pro term is required';
  end if;
  if not exists (
    select 1 from public.school_private_course_modules
    where id = p_module_id and course_id = p_course_id and parent_module_id is not null
  ) or not exists (
    select 1 from public.school_private_courses
    where id = p_course_id and school_id = p_school_id
  ) then
    raise exception 'School course lesson not found';
  end if;

  insert into public.school_private_course_quizzes (
    course_id, module_id, title, pass_score, questions, revision, status, created_by, updated_by
  ) values (
    p_course_id, p_module_id, btrim(p_title), p_pass_score, p_questions, 1, 'published', p_actor_id, p_actor_id
  )
  on conflict (module_id) do update
  set title = excluded.title,
      pass_score = excluded.pass_score,
      questions = excluded.questions,
      revision = public.school_private_course_quizzes.revision + 1,
      status = 'published',
      updated_by = excluded.updated_by,
      updated_at = now()
  returning id into v_quiz_id;
  return v_quiz_id;
end;
$$;

revoke all on function public.save_school_private_course_quiz(uuid, uuid, uuid, uuid, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_school_private_course_quiz(uuid, uuid, uuid, uuid, text, integer, jsonb) to service_role;

create or replace function public.archive_school_private_course_quiz(
  p_school_id uuid,
  p_course_id uuid,
  p_module_id uuid,
  p_actor_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member public.school_memberships%rowtype;
begin
  perform 1 from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;
  select * into v_member
  from public.school_memberships
  where school_id = p_school_id and user_id = p_actor_id
    and status = 'active' and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_member.role = 'teacher' and not exists (
    select 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = p_actor_id
      and role = 'teacher' and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and plan = 'pro' and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active School Pro term is required';
  end if;
  update public.school_private_course_quizzes
  set status = 'archived', revision = revision + 1, updated_by = p_actor_id, updated_at = now()
  where course_id = p_course_id and module_id = p_module_id
    and exists (
      select 1 from public.school_private_courses
      where id = p_course_id and school_id = p_school_id
    );
  if not found then
    raise exception 'School course quiz not found';
  end if;
end;
$$;

revoke all on function public.archive_school_private_course_quiz(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.archive_school_private_course_quiz(uuid, uuid, uuid, uuid) to service_role;

create or replace function public.submit_school_private_course_quiz_attempt(
  p_school_id uuid,
  p_course_id uuid,
  p_module_id uuid,
  p_student_id uuid,
  p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_quiz public.school_private_course_quizzes%rowtype;
  v_attempt_id uuid;
  v_score integer;
  v_total integer;
  v_passed boolean;
  v_attempted_at timestamptz := now();
  v_review jsonb;
begin
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Quiz answers must be an object';
  end if;
  if not public.school_private_course_student_can_interact(p_school_id, p_course_id, p_student_id) then
    raise exception 'Active School Pro course access required';
  end if;

  select * into v_quiz
  from public.school_private_course_quizzes
  where course_id = p_course_id and module_id = p_module_id and status = 'published'
  for update;
  if not found then
    raise exception 'School course quiz not found';
  end if;
  if not exists (
    select 1 from public.school_private_course_modules
    where id = p_module_id and course_id = p_course_id and parent_module_id is not null
  ) then
    raise exception 'School course lesson not found';
  end if;
  if jsonb_object_length(p_answers) > 50 or exists (
    select 1
    from jsonb_each(p_answers) as answer(key, value)
    where answer.key !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(answer.value) <> 'number'
      or coalesce(answer.value #>> '{}', '') !~ '^[1-4]$'
      or not exists (
        select 1 from jsonb_array_elements(v_quiz.questions) as question(value)
        where question.value ->> 'id' = answer.key
      )
  ) then
    raise exception 'Invalid quiz answers';
  end if;

  v_total := jsonb_array_length(v_quiz.questions);
  select count(*)
  into v_score
  from jsonb_array_elements(v_quiz.questions) as question(value)
  join jsonb_each(p_answers) as answer(key, value)
    on answer.key = question.value ->> 'id'
  where (answer.value #>> '{}')::integer = (question.value ->> 'correctAnswer')::integer;
  v_passed := v_score * 100 >= v_quiz.pass_score * v_total;

  insert into public.school_private_course_quiz_attempts (
    course_id, module_id, quiz_id, student_id, quiz_revision, score, total_questions,
    passed, answers, questions_snapshot, attempted_at
  ) values (
    p_course_id, p_module_id, v_quiz.id, p_student_id, v_quiz.revision, v_score, v_total,
    v_passed, p_answers, v_quiz.questions, v_attempted_at
  )
  returning id into v_attempt_id;

  if v_passed then
    insert into public.school_private_course_module_completions (course_id, module_id, student_id)
    values (p_course_id, p_module_id, p_student_id)
    on conflict (course_id, module_id, student_id) do nothing;
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'id', question.value ->> 'id',
      'question', question.value ->> 'question',
      'options', question.value -> 'options',
      'selected_answer', case
        when p_answers ? (question.value ->> 'id') then (p_answers ->> (question.value ->> 'id'))::integer
        else null
      end,
      'correct_answer', (question.value ->> 'correctAnswer')::integer,
      'explanation', question.value ->> 'explanation'
    )
    order by question.ordinality
  )
  into v_review
  from jsonb_array_elements(v_quiz.questions) with ordinality as question(value, ordinality);

  return jsonb_build_object(
    'id', v_attempt_id,
    'score', v_score,
    'totalQuestions', v_total,
    'passed', v_passed,
    'passScore', v_quiz.pass_score,
    'attemptedAt', v_attempted_at,
    'review', coalesce(v_review, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.submit_school_private_course_quiz_attempt(uuid, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_school_private_course_quiz_attempt(uuid, uuid, uuid, uuid, jsonb) to service_role;

create or replace function public.mark_school_private_course_module_complete(
  p_school_id uuid,
  p_course_id uuid,
  p_module_id uuid,
  p_student_id uuid
)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_completed_at timestamptz;
begin
  if not public.school_private_course_student_can_interact(p_school_id, p_course_id, p_student_id) then
    raise exception 'Active School Pro course access required';
  end if;
  if not exists (
    select 1 from public.school_private_course_modules
    where id = p_module_id and course_id = p_course_id and parent_module_id is not null
  ) then
    raise exception 'School course lesson not found';
  end if;
  if exists (
    select 1 from public.school_private_course_quizzes
    where course_id = p_course_id and module_id = p_module_id and status = 'published'
  ) and not exists (
    select 1
    from public.school_private_course_quiz_attempts attempt
    join public.school_private_course_quizzes quiz
      on quiz.id = attempt.quiz_id
      and quiz.revision = attempt.quiz_revision
      and quiz.status = 'published'
    where attempt.course_id = p_course_id
      and attempt.module_id = p_module_id
      and attempt.student_id = p_student_id
      and attempt.passed
  ) then
    raise exception 'Pass this lesson quiz before marking the lesson complete';
  end if;

  insert into public.school_private_course_module_completions (course_id, module_id, student_id)
  values (p_course_id, p_module_id, p_student_id)
  on conflict (course_id, module_id, student_id) do nothing;
  select completed_at into v_completed_at
  from public.school_private_course_module_completions
  where course_id = p_course_id and module_id = p_module_id and student_id = p_student_id;
  return v_completed_at;
end;
$$;

revoke all on function public.mark_school_private_course_module_complete(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.mark_school_private_course_module_complete(uuid, uuid, uuid, uuid) to service_role;
