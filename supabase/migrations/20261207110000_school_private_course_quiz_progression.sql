create or replace function public.school_private_course_lesson_prerequisites_passed(
  p_course_id uuid,
  p_module_id uuid,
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
    from public.school_private_course_modules current_lesson
    join public.school_private_course_modules current_parent
      on current_parent.id = current_lesson.parent_module_id
      and current_parent.course_id = current_lesson.course_id
    where current_lesson.id = p_module_id
      and current_lesson.course_id = p_course_id
      and current_lesson.parent_module_id is not null
  )
  and not exists (
    select 1
    from public.school_private_course_modules current_lesson
    join public.school_private_course_modules current_parent
      on current_parent.id = current_lesson.parent_module_id
      and current_parent.course_id = current_lesson.course_id
    join public.school_private_course_modules previous_lesson
      on previous_lesson.course_id = current_lesson.course_id
      and previous_lesson.parent_module_id is not null
    join public.school_private_course_modules previous_parent
      on previous_parent.id = previous_lesson.parent_module_id
      and previous_parent.course_id = previous_lesson.course_id
    join public.school_private_course_quizzes previous_quiz
      on previous_quiz.course_id = previous_lesson.course_id
      and previous_quiz.module_id = previous_lesson.id
      and previous_quiz.status = 'published'
    where current_lesson.id = p_module_id
      and current_lesson.course_id = p_course_id
      and row(
        previous_parent.sort_order,
        previous_parent.id,
        previous_lesson.sort_order,
        previous_lesson.id
      ) < row(
        current_parent.sort_order,
        current_parent.id,
        current_lesson.sort_order,
        current_lesson.id
      )
      and not exists (
        select 1
        from public.school_private_course_quiz_attempts attempt
        where attempt.course_id = p_course_id
          and attempt.module_id = previous_lesson.id
          and attempt.quiz_id = previous_quiz.id
          and attempt.student_id = p_student_id
          and attempt.quiz_revision = previous_quiz.revision
          and attempt.passed
      )
  );
$$;

revoke all on function public.school_private_course_lesson_prerequisites_passed(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.school_private_course_lesson_prerequisites_passed(uuid, uuid, uuid)
  to service_role;

create or replace function public.enforce_school_private_course_quiz_minimum_questions()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if jsonb_typeof(new.questions) <> 'array'
    or jsonb_array_length(new.questions) < 5 then
    raise exception 'A lesson quiz needs at least 5 questions';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_school_private_course_quiz_minimum_questions()
  from public, anon, authenticated;

drop trigger if exists school_private_course_quiz_minimum_questions
  on public.school_private_course_quizzes;
create trigger school_private_course_quiz_minimum_questions
  before insert or update of questions on public.school_private_course_quizzes
  for each row execute function public.enforce_school_private_course_quiz_minimum_questions();

create or replace function public.enforce_school_private_course_quiz_progression()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.school_private_course_lesson_prerequisites_passed(
    new.course_id,
    new.module_id,
    new.student_id
  ) then
    raise exception 'Pass previous lesson quizzes before continuing';
  end if;

  if tg_table_name = 'school_private_course_module_completions'
    and exists (
      select 1
      from public.school_private_course_quizzes quiz
      where quiz.course_id = new.course_id
        and quiz.module_id = new.module_id
        and quiz.status = 'published'
    )
    and not exists (
      select 1
      from public.school_private_course_quiz_attempts attempt
      join public.school_private_course_quizzes quiz
        on quiz.id = attempt.quiz_id
        and quiz.revision = attempt.quiz_revision
        and quiz.status = 'published'
      where attempt.course_id = new.course_id
        and attempt.module_id = new.module_id
        and attempt.student_id = new.student_id
        and attempt.passed
    ) then
    raise exception 'Pass this lesson quiz before completing it';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_school_private_course_quiz_progression()
  from public, anon, authenticated;

drop trigger if exists school_private_course_quiz_attempt_progression
  on public.school_private_course_quiz_attempts;
create trigger school_private_course_quiz_attempt_progression
  before insert on public.school_private_course_quiz_attempts
  for each row execute function public.enforce_school_private_course_quiz_progression();

drop trigger if exists school_private_course_completion_progression
  on public.school_private_course_module_completions;
create trigger school_private_course_completion_progression
  before insert on public.school_private_course_module_completions
  for each row execute function public.enforce_school_private_course_quiz_progression();
