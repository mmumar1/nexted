create table if not exists public.school_classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 120),
  academic_year text not null check (academic_year ~ '^[0-9]{4}/[0-9]{4}$'),
  status text not null default 'active' check (status in ('active', 'archived')),
  archived_at timestamptz,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, name, academic_year),
  check ((status = 'active' and archived_at is null) or (status = 'archived' and archived_at is not null)),
  check (
    case
      when academic_year ~ '^[0-9]{4}/[0-9]{4}$'
        then split_part(academic_year, '/', 2)::integer = split_part(academic_year, '/', 1)::integer + 1
      else false
    end
  )
);

create table if not exists public.school_class_memberships (
  class_id uuid not null references public.school_classes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'removed')),
  joined_at timestamptz not null default now(),
  removed_at timestamptz,
  primary key (class_id, student_id),
  check ((status = 'active' and removed_at is null) or status = 'removed')
);

create table if not exists public.school_learning_resource_class_targets (
  resource_id uuid not null references public.school_learning_resources(id) on delete cascade,
  class_id uuid not null references public.school_classes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (resource_id, class_id)
);

create index if not exists idx_school_classes_school
  on public.school_classes(school_id, academic_year, status, name);
create index if not exists idx_school_class_memberships_student
  on public.school_class_memberships(student_id, status, class_id);
create index if not exists idx_school_resource_class_targets_class
  on public.school_learning_resource_class_targets(class_id, resource_id);

alter table public.school_classes enable row level security;
alter table public.school_class_memberships enable row level security;
alter table public.school_learning_resource_class_targets enable row level security;
revoke all on public.school_classes, public.school_class_memberships, public.school_learning_resource_class_targets
  from anon, authenticated;
grant all on public.school_classes, public.school_class_memberships, public.school_learning_resource_class_targets
  to service_role;

create or replace function public.create_school_class(
  p_school_id uuid,
  p_actor_id uuid,
  p_name text,
  p_academic_year text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_membership public.school_memberships%rowtype;
  v_class_id uuid;
begin
  if nullif(btrim(p_name), '') is null
    or length(btrim(p_name)) > 120
    or coalesce(p_academic_year, '') !~ '^[0-9]{4}/[0-9]{4}$' then
    raise exception 'Invalid class name or academic year';
  end if;
  if split_part(p_academic_year, '/', 2)::integer <> split_part(p_academic_year, '/', 1)::integer + 1 then
    raise exception 'Invalid class name or academic year';
  end if;

  perform 1 from public.schools where id = p_school_id and status = 'active' for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select * into v_membership
  from public.school_memberships
  where school_id = p_school_id and user_id = p_actor_id
    and status = 'active' and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_membership.role = 'teacher' and not exists (
    select 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = p_actor_id
      and role = 'teacher' and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
  end if;

  insert into public.school_classes (school_id, name, academic_year, created_by)
  values (p_school_id, btrim(p_name), p_academic_year, p_actor_id)
  returning id into v_class_id;
  return v_class_id;
end;
$$;

revoke all on function public.create_school_class(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_school_class(uuid, uuid, text, text) to service_role;

create or replace function public.set_school_class_roster(
  p_school_id uuid,
  p_class_id uuid,
  p_actor_id uuid,
  p_student_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_membership public.school_memberships%rowtype;
begin
  if coalesce(cardinality(p_student_ids), 0) > 500
    or coalesce(cardinality(p_student_ids), 0) <>
      (select count(distinct selected.id) from unnest(coalesce(p_student_ids, array[]::uuid[])) as selected(id)) then
    raise exception 'Choose no more than 500 unique students';
  end if;

  perform 1 from public.schools where id = p_school_id and status = 'active' for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select * into v_membership
  from public.school_memberships
  where school_id = p_school_id and user_id = p_actor_id
    and status = 'active' and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_membership.role = 'teacher' and not exists (
    select 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = p_actor_id
      and role = 'teacher' and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
  end if;

  perform 1 from public.school_classes
  where id = p_class_id and school_id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'Active school class not found';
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
    raise exception 'Every class member must have an active student membership and seat';
  end if;

  if coalesce(cardinality(p_student_ids), 0) > 0 then
    insert into public.school_class_memberships (class_id, student_id, status, joined_at, removed_at)
    select p_class_id, selected.id, 'active', now(), null
    from unnest(p_student_ids) as selected(id)
    on conflict (class_id, student_id) do update
    set status = 'active', joined_at = now(), removed_at = null;
  end if;

  update public.school_class_memberships
  set status = 'removed', removed_at = now()
  where class_id = p_class_id
    and status = 'active'
    and not (student_id = any(coalesce(p_student_ids, array[]::uuid[])));

  update public.school_classes set updated_at = now() where id = p_class_id;
end;
$$;

revoke all on function public.set_school_class_roster(uuid, uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.set_school_class_roster(uuid, uuid, uuid, uuid[]) to service_role;

create or replace function public.create_school_learning_resource_with_targets(
  p_school_id uuid,
  p_actor_id uuid,
  p_type text,
  p_title text,
  p_content text,
  p_file_path text,
  p_file_name text,
  p_due_at timestamptz,
  p_student_ids uuid[],
  p_class_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_resource_id uuid;
  v_membership public.school_memberships%rowtype;
  v_student_count integer := coalesce(cardinality(p_student_ids), 0);
  v_class_count integer := coalesce(cardinality(p_class_ids), 0);
begin
  if p_type is null
    or p_type not in ('material', 'assignment')
    or nullif(btrim(coalesce(p_title, '')), '') is null
    or length(btrim(coalesce(p_title, ''))) > 200
    or length(coalesce(p_content, '')) > 30000
    or (nullif(coalesce(p_content, ''), '') is null and p_file_path is null)
    or (p_type = 'material' and p_due_at is not null)
    or v_student_count > 500
    or v_class_count > 200
    or v_student_count + v_class_count = 0
    or v_student_count <> (
      select count(distinct selected.id)
      from unnest(coalesce(p_student_ids, array[]::uuid[])) as selected(id)
    )
    or v_class_count <> (
      select count(distinct selected.id)
      from unnest(coalesce(p_class_ids, array[]::uuid[])) as selected(id)
    ) then
    raise exception 'Invalid school resource details or targets';
  end if;

  perform 1 from public.schools where id = p_school_id and status = 'active' for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select * into v_membership
  from public.school_memberships
  where school_id = p_school_id and user_id = p_actor_id
    and status = 'active' and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_membership.role = 'teacher' and not exists (
    select 1 from public.school_seat_assignments
    where school_id = p_school_id and user_id = p_actor_id
      and role = 'teacher' and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1 from public.school_partnership_entitlements
    where school_id = p_school_id and status = 'active'
      and starts_at <= now() and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
  end if;

  if v_student_count > 0 and (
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
  ) <> v_student_count then
    raise exception 'Every resource target must have an active student membership and seat';
  end if;

  if v_class_count > 0 and (
    select count(*)
    from public.school_classes
    where school_id = p_school_id and status = 'active' and id = any(p_class_ids)
  ) <> v_class_count then
    raise exception 'Every resource class target must be active in this school';
  end if;

  insert into public.school_learning_resources (
    school_id, type, title, content, file_path, file_name, due_at, created_by
  ) values (
    p_school_id, p_type, btrim(p_title), coalesce(p_content, ''),
    p_file_path, p_file_name, p_due_at, p_actor_id
  )
  returning id into v_resource_id;

  if v_student_count > 0 then
    insert into public.school_learning_resource_targets (resource_id, student_id)
    select v_resource_id, selected.id
    from unnest(p_student_ids) as selected(id);
  end if;
  if v_class_count > 0 then
    insert into public.school_learning_resource_class_targets (resource_id, class_id)
    select v_resource_id, selected.id
    from unnest(p_class_ids) as selected(id);
  end if;

  return v_resource_id;
end;
$$;

revoke all on function public.create_school_learning_resource_with_targets(uuid, uuid, text, text, text, text, text, timestamptz, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.create_school_learning_resource_with_targets(uuid, uuid, text, text, text, text, text, timestamptz, uuid[], uuid[]) to service_role;

create or replace function public.remove_school_class_membership_when_school_membership_ends()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.role = 'student' and (new.role <> 'student' or new.status <> 'active') then
    update public.school_class_memberships class_membership
    set status = 'removed', removed_at = now()
    from public.school_classes school_class
    where class_membership.class_id = school_class.id
      and school_class.school_id = new.school_id
      and class_membership.student_id = new.user_id
      and class_membership.status = 'active';
  end if;
  return new;
end;
$$;

drop trigger if exists school_class_membership_school_access_ended on public.school_memberships;
create trigger school_class_membership_school_access_ended
after update of status, role on public.school_memberships
for each row
execute function public.remove_school_class_membership_when_school_membership_ends();

create or replace function public.remove_school_class_membership_when_student_seat_revoked()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if old.status = 'active' and new.status = 'revoked' and old.role = 'student' then
    update public.school_class_memberships class_membership
    set status = 'removed', removed_at = now()
    from public.school_classes school_class
    where class_membership.class_id = school_class.id
      and school_class.school_id = new.school_id
      and class_membership.student_id = new.user_id
      and class_membership.status = 'active';
  end if;
  return new;
end;
$$;

drop trigger if exists school_class_membership_student_seat_revoked on public.school_seat_assignments;
create trigger school_class_membership_student_seat_revoked
after update of status on public.school_seat_assignments
for each row
execute function public.remove_school_class_membership_when_student_seat_revoked();
