insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
) values (
  'school-learning-resources',
  'school-learning-resources',
  false,
  3145728,
  array['application/pdf']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.school_learning_resources (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  type text not null check (type in ('material', 'assignment')),
  title text not null check (length(btrim(title)) between 1 and 200),
  content text not null default '' check (length(content) <= 30000),
  file_path text,
  file_name text,
  due_at timestamptz,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((file_path is null) = (file_name is null)),
  check (type = 'assignment' or due_at is null),
  check (length(content) > 0 or file_path is not null)
);

create table if not exists public.school_learning_resource_targets (
  resource_id uuid not null references public.school_learning_resources(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (resource_id, student_id)
);

create index if not exists idx_school_learning_resources_school
  on public.school_learning_resources(school_id, status, created_at desc);
create index if not exists idx_school_learning_resource_targets_student
  on public.school_learning_resource_targets(student_id, resource_id);

alter table public.school_learning_resources enable row level security;
alter table public.school_learning_resource_targets enable row level security;
revoke all on public.school_learning_resources, public.school_learning_resource_targets
  from anon, authenticated;
grant all on public.school_learning_resources, public.school_learning_resource_targets
  to service_role;

comment on table public.school_learning_resources is
  'School-owned notes, PDFs, and assignments. All reads and writes go through authorized server APIs.';
comment on table public.school_learning_resource_targets is
  'Explicit student audience for a school learning resource; student access also requires active membership, entitlement, and seat.';

create or replace function public.create_school_learning_resource(
  p_school_id uuid,
  p_actor_id uuid,
  p_type text,
  p_title text,
  p_content text,
  p_file_path text,
  p_file_name text,
  p_due_at timestamptz,
  p_student_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_resource_id uuid;
  v_membership public.school_memberships%rowtype;
begin
  if p_type not in ('material', 'assignment')
    or nullif(btrim(p_title), '') is null
    or length(btrim(p_title)) > 200
    or length(coalesce(p_content, '')) > 30000
    or (nullif(coalesce(p_content, ''), '') is null and p_file_path is null)
    or (p_type = 'material' and p_due_at is not null)
    or coalesce(cardinality(p_student_ids), 0) < 1
    or cardinality(p_student_ids) > 500
    or cardinality(p_student_ids) <> (
      select count(distinct selected.id)
      from unnest(p_student_ids) as selected(id)
    ) then
    raise exception 'Invalid school resource details or student targets';
  end if;

  perform 1
  from public.schools
  where id = p_school_id and status = 'active'
  for update;
  if not found then
    raise exception 'School not found or active';
  end if;

  select *
  into v_membership
  from public.school_memberships
  where school_id = p_school_id
    and user_id = p_actor_id
    and status = 'active'
    and role in ('school_admin', 'teacher');
  if not found then
    raise exception 'Active school staff membership required';
  end if;
  if v_membership.role = 'teacher' and not exists (
    select 1
    from public.school_seat_assignments
    where school_id = p_school_id
      and user_id = p_actor_id
      and role = 'teacher'
      and status = 'active'
  ) then
    raise exception 'An assigned teacher seat is required';
  end if;
  if not exists (
    select 1
    from public.school_partnership_entitlements
    where school_id = p_school_id
      and status = 'active'
      and starts_at <= now()
      and ends_at > now()
  ) then
    raise exception 'An active school subscription is required';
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
    raise exception 'Every resource target must have an active student membership and seat';
  end if;

  insert into public.school_learning_resources (
    school_id, type, title, content, file_path, file_name, due_at, created_by
  ) values (
    p_school_id,
    p_type,
    btrim(p_title),
    coalesce(p_content, ''),
    p_file_path,
    p_file_name,
    p_due_at,
    p_actor_id
  )
  returning id into v_resource_id;

  insert into public.school_learning_resource_targets (resource_id, student_id)
  select v_resource_id, selected.id
  from unnest(p_student_ids) as selected(id);

  return v_resource_id;
end;
$$;

revoke all on function public.create_school_learning_resource(uuid, uuid, text, text, text, text, text, timestamptz, uuid[]) from public, anon, authenticated;
grant execute on function public.create_school_learning_resource(uuid, uuid, text, text, text, text, text, timestamptz, uuid[]) to service_role;
