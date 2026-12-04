alter table public.modules
  add column if not exists content_blocks jsonb;

comment on column public.modules.content_blocks is
  'Optional typed interactive lesson blocks. NULL preserves legacy Markdown content.';

create or replace function public.create_course_draft_from_import(
  p_title text,
  p_description text,
  p_instructor_id uuid,
  p_modules jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course_id uuid;
  v_module_ids uuid[] := array[]::uuid[];
  v_module jsonb;
  v_ordinality bigint;
  v_parent_value jsonb;
  v_parent_index integer;
  v_parent_module_id uuid;
  v_video_urls text[];
  v_module_count integer;
begin
  if nullif(trim(p_title), '') is null or nullif(trim(p_description), '') is null then
    raise exception 'Course title and description are required';
  end if;
  if p_modules is null or jsonb_typeof(p_modules) <> 'array' then
    raise exception 'Course modules must be an array';
  end if;
  v_module_count := jsonb_array_length(p_modules);
  if v_module_count < 2 or v_module_count > 200 then
    raise exception 'Course imports must contain between 2 and 200 modules and lessons';
  end if;

  insert into public.courses (
    title, description, access_code, enrollment_mode, instructor_id, is_published, published_at
  ) values (
    trim(p_title), trim(p_description), '', 'self'::public.enrollment_mode, p_instructor_id, false, null
  )
  returning id into v_course_id;

  for v_module, v_ordinality in
    select item.value, item.ordinality
    from jsonb_array_elements(p_modules) with ordinality as item(value, ordinality)
    order by item.ordinality
  loop
    v_parent_value := v_module -> 'parentIndex';
    v_parent_module_id := null;
    if v_parent_value is not null and jsonb_typeof(v_parent_value) <> 'null' then
      v_parent_index := (v_parent_value #>> '{}')::integer + 1;
      if v_parent_index < 1 or v_parent_index >= v_ordinality then
        raise exception 'Each lesson must refer to a preceding course module';
      end if;
      v_parent_module_id := v_module_ids[v_parent_index];
      if v_parent_module_id is null then
        raise exception 'Lessons must be nested directly under a course module';
      end if;
    end if;

    select coalesce(array_agg(value), array[]::text[])
    into v_video_urls
    from jsonb_array_elements_text(coalesce(v_module -> 'videoUrls', '[]'::jsonb)) as videos(value);

    insert into public.modules (
      course_id, title, sort_order, content, content_blocks, video_url, video_urls, parent_module_id, duration_minutes
    ) values (
      v_course_id,
      trim(v_module ->> 'title'),
      (v_module ->> 'order')::integer,
      coalesce(v_module ->> 'content', ''),
      nullif(v_module -> 'contentBlocks', 'null'::jsonb),
      v_video_urls[1],
      v_video_urls,
      v_parent_module_id,
      30
    )
    returning id into v_parent_module_id;

    v_module_ids := array_append(v_module_ids, v_parent_module_id);
  end loop;

  return v_course_id;
end;
$$;

revoke all on function public.create_course_draft_from_import(text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_course_draft_from_import(text, text, uuid, jsonb) to service_role;

create or replace function public.append_course_draft_from_import(
  p_course_id uuid,
  p_modules jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course public.courses%rowtype;
  v_module_ids uuid[] := array[]::uuid[];
  v_module jsonb;
  v_ordinality bigint;
  v_parent_value jsonb;
  v_parent_index integer;
  v_parent_module_id uuid;
  v_video_urls text[];
  v_module_count integer;
  v_root_order_offset integer;
  v_order integer;
begin
  if p_modules is null or jsonb_typeof(p_modules) <> 'array' then
    raise exception 'Course modules must be an array';
  end if;
  v_module_count := jsonb_array_length(p_modules);
  if v_module_count < 2 or v_module_count > 200 then
    raise exception 'Course imports must contain between 2 and 200 modules and lessons';
  end if;

  select * into v_course
  from public.courses
  where id = p_course_id
  for update;
  if not found then
    raise exception 'Course not found';
  end if;

  select coalesce(max(sort_order), 0)
  into v_root_order_offset
  from public.modules
  where course_id = p_course_id and parent_module_id is null;

  for v_module, v_ordinality in
    select item.value, item.ordinality
    from jsonb_array_elements(p_modules) with ordinality as item(value, ordinality)
    order by item.ordinality
  loop
    v_parent_value := v_module -> 'parentIndex';
    v_parent_module_id := null;
    if v_parent_value is not null and jsonb_typeof(v_parent_value) <> 'null' then
      v_parent_index := (v_parent_value #>> '{}')::integer + 1;
      if v_parent_index < 1 or v_parent_index >= v_ordinality then
        raise exception 'Each lesson must refer to a preceding course module';
      end if;
      v_parent_module_id := v_module_ids[v_parent_index];
      if v_parent_module_id is null then
        raise exception 'Lessons must be nested directly under a course module';
      end if;
      v_order := (v_module ->> 'order')::integer;
    else
      v_order := v_root_order_offset + (v_module ->> 'order')::integer;
    end if;

    select coalesce(array_agg(value), array[]::text[])
    into v_video_urls
    from jsonb_array_elements_text(coalesce(v_module -> 'videoUrls', '[]'::jsonb)) as videos(value);

    insert into public.modules (
      course_id, title, sort_order, content, content_blocks, video_url, video_urls, parent_module_id, duration_minutes
    ) values (
      p_course_id,
      trim(v_module ->> 'title'),
      v_order,
      coalesce(v_module ->> 'content', ''),
      nullif(v_module -> 'contentBlocks', 'null'::jsonb),
      v_video_urls[1],
      v_video_urls,
      v_parent_module_id,
      30
    )
    returning id into v_parent_module_id;

    v_module_ids := array_append(v_module_ids, v_parent_module_id);
  end loop;

  return p_course_id;
end;
$$;

revoke all on function public.append_course_draft_from_import(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.append_course_draft_from_import(uuid, jsonb) to service_role;

create table if not exists public.school_private_courses (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  description text not null check (length(btrim(description)) between 1 and 2000),
  status text not null default 'published' check (status in ('published', 'archived')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.school_private_course_modules (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 200),
  sort_order integer not null check (sort_order > 0),
  content text not null default '',
  content_blocks jsonb,
  video_urls text[] not null default '{}',
  parent_module_id uuid references public.school_private_course_modules(id) on delete set null,
  duration_minutes integer not null default 30 check (duration_minutes > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.school_private_course_rosters (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid not null references public.profiles(id),
  status text not null default 'active' check (status in ('active', 'revoked')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  grace_expires_at timestamptz,
  unique (course_id, student_id),
  check (
    (status = 'active' and revoked_at is null)
    or (status = 'revoked' and revoked_at is not null)
  )
);

create index if not exists idx_school_private_courses_school
  on public.school_private_courses(school_id, status, created_at desc);
create index if not exists idx_school_private_course_modules_order
  on public.school_private_course_modules(course_id, sort_order);
create index if not exists idx_school_private_course_rosters_student
  on public.school_private_course_rosters(student_id, status, course_id);

alter table public.school_private_courses enable row level security;
alter table public.school_private_course_modules enable row level security;
alter table public.school_private_course_rosters enable row level security;
revoke all on public.school_private_courses, public.school_private_course_modules, public.school_private_course_rosters
  from anon, authenticated;
grant all on public.school_private_courses, public.school_private_course_modules, public.school_private_course_rosters
  to service_role;

create or replace function public.grant_school_course_grace_on_membership_end()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'active' and (
    new.status in ('left', 'removed')
    or old.role is distinct from new.role
  ) then
    update public.school_private_course_rosters roster
    set status = 'revoked',
        revoked_at = now(),
        grace_expires_at = coalesce(roster.grace_expires_at, now() + interval '28 days')
    where roster.student_id = new.user_id
      and roster.status = 'active'
      and exists (
        select 1
        from public.school_private_courses course
        where course.id = roster.course_id and course.school_id = new.school_id
      );
  end if;
  return new;
end;
$$;

drop trigger if exists school_membership_end_grants_course_grace on public.school_memberships;
create trigger school_membership_end_grants_course_grace
after update of status, role on public.school_memberships
for each row
execute function public.grant_school_course_grace_on_membership_end();

create or replace function public.grant_school_course_grace_on_seat_revoke()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'active' and new.status = 'revoked' and old.role = 'student' then
    update public.school_private_course_rosters roster
    set status = 'revoked',
        revoked_at = coalesce(new.revoked_at, now()),
        grace_expires_at = coalesce(roster.grace_expires_at, now() + interval '28 days')
    where roster.student_id = new.user_id
      and roster.status = 'active'
      and exists (
        select 1
        from public.school_private_courses course
        where course.id = roster.course_id and course.school_id = new.school_id
      );
  end if;
  return new;
end;
$$;

drop trigger if exists school_student_seat_revoke_grants_course_grace on public.school_seat_assignments;
create trigger school_student_seat_revoke_grants_course_grace
after update of status on public.school_seat_assignments
for each row
execute function public.grant_school_course_grace_on_seat_revoke();

create or replace function public.create_school_private_course(
  p_school_id uuid,
  p_actor_id uuid,
  p_title text,
  p_description text,
  p_modules jsonb,
  p_student_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course_id uuid;
  v_module_ids uuid[] := array[]::uuid[];
  v_module jsonb;
  v_ordinality bigint;
  v_parent_value jsonb;
  v_parent_index integer;
  v_parent_module_id uuid;
  v_video_urls text[];
  v_module_count integer;
  v_member public.school_memberships%rowtype;
begin
  if nullif(trim(p_title), '') is null or length(trim(p_title)) > 200
    or nullif(trim(p_description), '') is null or length(trim(p_description)) > 2000 then
    raise exception 'Course title and description are required';
  end if;
  if p_modules is null or jsonb_typeof(p_modules) <> 'array' then
    raise exception 'Course modules must be an array';
  end if;
  v_module_count := jsonb_array_length(p_modules);
  if v_module_count < 2 or v_module_count > 200 then
    raise exception 'A course needs at least one module and one lesson';
  end if;
  if coalesce(cardinality(p_student_ids), 0) < 1 or cardinality(p_student_ids) > 500
    or (select count(*) from unnest(p_student_ids) as assigned(id))
      <> (select count(distinct id) from unnest(p_student_ids) as assigned(id)) then
    raise exception 'Choose between 1 and 500 unique students';
  end if;

  perform 1 from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select * into v_member
  from public.school_memberships
  where school_id = p_school_id and user_id = p_actor_id and status = 'active'
    and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_member.role = 'teacher' and not exists (
    select 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = p_actor_id and role = 'teacher' and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and plan = 'pro' and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active School Pro term is required to create private courses';
  end if;

  if (
    select count(*)
    from public.school_memberships membership
    join public.school_seat_assignments seat
      on seat.school_id = membership.school_id
      and seat.user_id = membership.user_id
      and seat.role = 'student'
      and seat.status = 'active'
    where membership.school_id = p_school_id
      and membership.status = 'active'
      and membership.role = 'student'
      and membership.user_id = any(p_student_ids)
  ) <> cardinality(p_student_ids) then
    raise exception 'Every assigned learner must have an active student membership and seat';
  end if;

  insert into public.school_private_courses (school_id, title, description, created_by)
  values (p_school_id, trim(p_title), trim(p_description), p_actor_id)
  returning id into v_course_id;

  for v_module, v_ordinality in
    select item.value, item.ordinality
    from jsonb_array_elements(p_modules) with ordinality as item(value, ordinality)
    order by item.ordinality
  loop
    v_parent_value := v_module -> 'parentIndex';
    v_parent_module_id := null;
    if v_parent_value is not null and jsonb_typeof(v_parent_value) <> 'null' then
      v_parent_index := (v_parent_value #>> '{}')::integer + 1;
      if v_parent_index < 1 or v_parent_index >= v_ordinality then
        raise exception 'Each lesson must refer to a preceding module';
      end if;
      v_parent_module_id := v_module_ids[v_parent_index];
      if v_parent_module_id is null then
        raise exception 'Lessons must be nested directly under a module';
      end if;
    elsif nullif(trim(v_module ->> 'content'), '') is not null
      or jsonb_array_length(coalesce(v_module -> 'contentBlocks', '[]'::jsonb)) > 0
      or jsonb_array_length(coalesce(v_module -> 'videoUrls', '[]'::jsonb)) > 0 then
      raise exception 'Module headings cannot contain lesson content';
    end if;

    select coalesce(array_agg(value), array[]::text[])
    into v_video_urls
    from jsonb_array_elements_text(coalesce(v_module -> 'videoUrls', '[]'::jsonb)) as videos(value);

    insert into public.school_private_course_modules (
      course_id, title, sort_order, content, content_blocks, video_urls, parent_module_id, duration_minutes
    ) values (
      v_course_id,
      trim(v_module ->> 'title'),
      (v_module ->> 'order')::integer,
      coalesce(v_module ->> 'content', ''),
      nullif(v_module -> 'contentBlocks', 'null'::jsonb),
      v_video_urls,
      v_parent_module_id,
      30
    )
    returning id into v_parent_module_id;

    v_module_ids := array_append(v_module_ids, v_parent_module_id);
  end loop;

  insert into public.school_private_course_rosters (course_id, student_id, granted_by)
  select v_course_id, assigned.id, p_actor_id
  from unnest(p_student_ids) as assigned(id);

  return v_course_id;
end;
$$;

revoke all on function public.create_school_private_course(uuid, uuid, text, text, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.create_school_private_course(uuid, uuid, text, text, jsonb, uuid[]) to service_role;
