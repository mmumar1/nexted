create table if not exists public.school_private_course_class_targets (
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  class_id uuid not null references public.school_classes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (course_id, class_id)
);

create table if not exists public.school_private_course_class_rosters (
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  class_id uuid not null references public.school_classes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'revoked')),
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  grace_expires_at timestamptz,
  primary key (course_id, class_id, student_id),
  check (
    (status = 'active' and revoked_at is null and grace_expires_at is null)
    or (status = 'revoked' and revoked_at is not null)
  )
);

create index if not exists idx_school_private_course_class_targets_class
  on public.school_private_course_class_targets(class_id, course_id);
create index if not exists idx_school_private_course_class_rosters_student
  on public.school_private_course_class_rosters(student_id, status, course_id);
create index if not exists idx_school_private_course_class_rosters_class
  on public.school_private_course_class_rosters(class_id, student_id, status);

alter table public.school_private_course_class_targets enable row level security;
alter table public.school_private_course_class_rosters enable row level security;
revoke all on public.school_private_course_class_targets, public.school_private_course_class_rosters
  from anon, authenticated;
grant all on public.school_private_course_class_targets, public.school_private_course_class_rosters
  to service_role;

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
  if coalesce(cardinality(p_student_ids), 0) > 500
    or coalesce(cardinality(p_student_ids), 0) <>
      (select count(distinct id) from unnest(coalesce(p_student_ids, array[]::uuid[])) as selected(id)) then
    raise exception 'Choose no more than 500 unique students';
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

  if coalesce(cardinality(p_student_ids), 0) > 0 and (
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

  if coalesce(cardinality(p_student_ids), 0) > 0 then
    insert into public.school_private_course_rosters (course_id, student_id, granted_by)
    select v_course_id, assigned.id, p_actor_id
    from unnest(p_student_ids) as assigned(id);
  end if;

  return v_course_id;
end;
$$;

revoke all on function public.create_school_private_course(uuid, uuid, text, text, jsonb, uuid[]) from public, anon, authenticated;
grant execute on function public.create_school_private_course(uuid, uuid, text, text, jsonb, uuid[]) to service_role;

create or replace function public.set_school_private_course_class_targets(
  p_school_id uuid,
  p_course_id uuid,
  p_actor_id uuid,
  p_class_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_member public.school_memberships%rowtype;
begin
  if coalesce(cardinality(p_class_ids), 0) > 200
    or coalesce(cardinality(p_class_ids), 0) <>
      (select count(distinct id) from unnest(coalesce(p_class_ids, array[]::uuid[])) as selected(id)) then
    raise exception 'Choose no more than 200 unique classes';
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
    raise exception 'An active School Pro term is required';
  end if;
  perform 1 from public.school_private_courses
  where id = p_course_id and school_id = p_school_id
  for update;
  if not found then
    raise exception 'School course not found';
  end if;

  if coalesce(cardinality(p_class_ids), 0) > 0 and (
    select count(*)
    from public.school_classes
    where school_id = p_school_id and id = any(p_class_ids)
  ) <> cardinality(p_class_ids) then
    raise exception 'Every class target must belong to this school';
  end if;
  perform 1 from public.school_classes
  where school_id = p_school_id and id = any(coalesce(p_class_ids, array[]::uuid[]))
  for update;

  update public.school_private_course_class_rosters
  set status = 'revoked',
      revoked_at = now(),
      grace_expires_at = coalesce(grace_expires_at, now() + interval '28 days')
  where course_id = p_course_id
    and status = 'active'
    and not (class_id = any(coalesce(p_class_ids, array[]::uuid[])));

  delete from public.school_private_course_class_targets
  where course_id = p_course_id
    and not (class_id = any(coalesce(p_class_ids, array[]::uuid[])));

  if coalesce(cardinality(p_class_ids), 0) > 0 then
    insert into public.school_private_course_class_targets (course_id, class_id)
    select p_course_id, selected.id
    from unnest(p_class_ids) as selected(id)
    on conflict (course_id, class_id) do nothing;

    update public.school_private_course_class_rosters grant_row
    set status = 'revoked',
        revoked_at = now(),
        grace_expires_at = coalesce(grant_row.grace_expires_at, now() + interval '28 days')
    where grant_row.course_id = p_course_id
      and grant_row.class_id = any(p_class_ids)
      and grant_row.status = 'active'
      and not exists (
        select 1
        from public.school_class_memberships class_membership
        join public.school_classes school_class
          on school_class.id = class_membership.class_id
          and school_class.status = 'active'
        join public.school_memberships membership
          on membership.school_id = school_class.school_id
          and membership.user_id = class_membership.student_id
          and membership.status = 'active'
          and membership.role = 'student'
        join public.school_seat_assignments seat
          on seat.school_id = school_class.school_id
          and seat.user_id = class_membership.student_id
          and seat.role = 'student'
          and seat.status = 'active'
        where class_membership.class_id = grant_row.class_id
          and class_membership.student_id = grant_row.student_id
          and class_membership.status = 'active'
      );

    insert into public.school_private_course_class_rosters (
      course_id, class_id, student_id, status, granted_at, revoked_at, grace_expires_at
    )
    select p_course_id, class_membership.class_id, class_membership.student_id, 'active', now(), null, null
    from public.school_class_memberships class_membership
    join public.school_classes school_class
      on school_class.id = class_membership.class_id
      and school_class.school_id = p_school_id
      and school_class.status = 'active'
    join public.school_memberships membership
      on membership.school_id = p_school_id
      and membership.user_id = class_membership.student_id
      and membership.status = 'active'
      and membership.role = 'student'
    join public.school_seat_assignments seat
      on seat.school_id = p_school_id
      and seat.user_id = class_membership.student_id
      and seat.role = 'student'
      and seat.status = 'active'
    where class_membership.class_id = any(p_class_ids)
      and class_membership.status = 'active'
    on conflict (course_id, class_id, student_id) do update
    set status = 'active', granted_at = now(), revoked_at = null, grace_expires_at = null;
  end if;
end;
$$;

revoke all on function public.set_school_private_course_class_targets(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.set_school_private_course_class_targets(uuid, uuid, uuid, uuid[]) to service_role;

create or replace function public.create_school_private_course_with_targets(
  p_school_id uuid,
  p_actor_id uuid,
  p_title text,
  p_description text,
  p_modules jsonb,
  p_student_ids uuid[],
  p_class_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_course_id uuid;
begin
  if coalesce(cardinality(p_student_ids), 0) + coalesce(cardinality(p_class_ids), 0) = 0 then
    raise exception 'Assign the course to at least one student or class';
  end if;
  if coalesce(cardinality(p_class_ids), 0) > 200
    or coalesce(cardinality(p_class_ids), 0) <>
      (select count(distinct id) from unnest(coalesce(p_class_ids, array[]::uuid[])) as selected(id)) then
    raise exception 'Choose no more than 200 unique classes';
  end if;

  v_course_id := public.create_school_private_course(
    p_school_id, p_actor_id, p_title, p_description, p_modules, p_student_ids
  );
  perform public.set_school_private_course_class_targets(
    p_school_id, v_course_id, p_actor_id, p_class_ids
  );
  return v_course_id;
end;
$$;

revoke all on function public.create_school_private_course_with_targets(uuid, uuid, text, text, jsonb, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.create_school_private_course_with_targets(uuid, uuid, text, text, jsonb, uuid[], uuid[]) to service_role;

create or replace function public.sync_school_private_course_class_rosters()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_class_id uuid;
  v_student_id uuid;
  v_membership_status text;
begin
  if tg_op = 'DELETE' then
    v_class_id := old.class_id;
    v_student_id := old.student_id;
    v_membership_status := 'removed';
  else
    v_class_id := new.class_id;
    v_student_id := new.student_id;
    v_membership_status := new.status;
  end if;

  if v_membership_status = 'active' then
    insert into public.school_private_course_class_rosters (
      course_id, class_id, student_id, status, granted_at, revoked_at, grace_expires_at
    )
    select target.course_id, target.class_id, v_student_id, 'active', now(), null, null
    from public.school_private_course_class_targets target
    join public.school_classes school_class
      on school_class.id = target.class_id
      and school_class.status = 'active'
    join public.school_memberships membership
      on membership.school_id = school_class.school_id
      and membership.user_id = v_student_id
      and membership.status = 'active'
      and membership.role = 'student'
    join public.school_seat_assignments seat
      on seat.school_id = school_class.school_id
      and seat.user_id = v_student_id
      and seat.role = 'student'
      and seat.status = 'active'
    where target.class_id = v_class_id
    on conflict (course_id, class_id, student_id) do update
    set status = 'active', granted_at = now(), revoked_at = null, grace_expires_at = null;
  else
    update public.school_private_course_class_rosters grant_row
    set status = 'revoked',
        revoked_at = now(),
        grace_expires_at = coalesce(grant_row.grace_expires_at, now() + interval '28 days')
    from public.school_private_course_class_targets target
    where target.course_id = grant_row.course_id
      and target.class_id = v_class_id
      and grant_row.class_id = v_class_id
      and grant_row.student_id = v_student_id
      and grant_row.status = 'active';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists school_class_membership_sync_private_course_grants_insert on public.school_class_memberships;
create trigger school_class_membership_sync_private_course_grants_insert
after insert on public.school_class_memberships
for each row
execute function public.sync_school_private_course_class_rosters();

drop trigger if exists school_class_membership_sync_private_course_grants_update on public.school_class_memberships;
create trigger school_class_membership_sync_private_course_grants_update
after update of status on public.school_class_memberships
for each row
when (old.status is distinct from new.status)
execute function public.sync_school_private_course_class_rosters();

drop trigger if exists school_class_membership_sync_private_course_grants_delete on public.school_class_memberships;
create trigger school_class_membership_sync_private_course_grants_delete
after delete on public.school_class_memberships
for each row
execute function public.sync_school_private_course_class_rosters();

create or replace function public.sync_school_private_course_class_rosters_on_class_status()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'archived' then
    update public.school_private_course_class_rosters
    set status = 'revoked',
        revoked_at = now(),
        grace_expires_at = coalesce(grace_expires_at, now() + interval '28 days')
    where class_id = new.id and status = 'active';
  elsif new.status = 'active' then
    insert into public.school_private_course_class_rosters (
      course_id, class_id, student_id, status, granted_at, revoked_at, grace_expires_at
    )
    select target.course_id, class_membership.class_id, class_membership.student_id, 'active', now(), null, null
    from public.school_private_course_class_targets target
    join public.school_class_memberships class_membership
      on class_membership.class_id = target.class_id
      and class_membership.status = 'active'
    join public.school_memberships membership
      on membership.school_id = new.school_id
      and membership.user_id = class_membership.student_id
      and membership.status = 'active'
      and membership.role = 'student'
    join public.school_seat_assignments seat
      on seat.school_id = new.school_id
      and seat.user_id = class_membership.student_id
      and seat.role = 'student'
      and seat.status = 'active'
    where target.class_id = new.id
    on conflict (course_id, class_id, student_id) do update
    set status = 'active', granted_at = now(), revoked_at = null, grace_expires_at = null;
  end if;
  return new;
end;
$$;

drop trigger if exists school_class_status_sync_private_course_grants on public.school_classes;
create trigger school_class_status_sync_private_course_grants
after update of status on public.school_classes
for each row
when (old.status is distinct from new.status)
execute function public.sync_school_private_course_class_rosters_on_class_status();

create or replace function public.remove_school_class_membership_when_school_membership_deleted()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.role = 'student' then
    update public.school_class_memberships
    set status = 'removed', removed_at = now()
    where student_id = old.user_id
      and status = 'active'
      and class_id in (
        select id from public.school_classes where school_id = old.school_id
      );
  end if;
  return old;
end;
$$;

drop trigger if exists school_class_membership_school_access_deleted on public.school_memberships;
create trigger school_class_membership_school_access_deleted
after delete on public.school_memberships
for each row
execute function public.remove_school_class_membership_when_school_membership_deleted();

create or replace function public.grant_school_course_grace_on_membership_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.role = 'student' then
    update public.school_private_course_rosters roster
    set status = 'revoked',
        revoked_at = now(),
        grace_expires_at = coalesce(roster.grace_expires_at, now() + interval '28 days')
    where roster.student_id = old.user_id
      and roster.status = 'active'
      and exists (
        select 1
        from public.school_private_courses course
        where course.id = roster.course_id and course.school_id = old.school_id
      );
  end if;
  return old;
end;
$$;

drop trigger if exists school_membership_delete_grants_course_grace on public.school_memberships;
create trigger school_membership_delete_grants_course_grace
after delete on public.school_memberships
for each row
execute function public.grant_school_course_grace_on_membership_delete();
