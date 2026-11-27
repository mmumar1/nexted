create or replace function public.approve_school_partnership(
  p_interest_id uuid,
  p_reviewer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_application public.partnership_interests%rowtype;
  v_school public.schools%rowtype;
  v_owner_id uuid;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_reviewer_id and role in ('admin', 'super_admin')
  ) then
    raise exception 'Administrator access required';
  end if;

  select * into v_application
  from public.partnership_interests
  where id = p_interest_id
  for update;
  if not found then
    raise exception 'School application not found';
  end if;

  if v_application.school_id is not null then
    select * into v_school from public.schools where id = v_application.school_id;
    if found then
      return to_jsonb(v_school);
    end if;
  end if;

  select id into v_owner_id
  from public.profiles
  where lower(email) = lower(v_application.email_address)
  limit 1;
  if v_owner_id is null then
    raise exception 'The school contact must create a Learnpedia account before the application can be approved';
  end if;

  insert into public.schools (
    name, address, city_or_lga, state, school_type, website_or_social_page
  )
  values (
    v_application.school_name,
    v_application.school_address,
    v_application.city_or_lga,
    v_application.state,
    v_application.school_type,
    v_application.website_or_social_page
  )
  returning * into v_school;

  insert into public.school_memberships (school_id, user_id, role, status, invited_by)
  values (v_school.id, v_owner_id, 'school_admin', 'active', p_reviewer_id)
  on conflict (school_id, user_id)
  do update set role = 'school_admin', status = 'active';

  update public.partnership_interests
  set review_status = 'approved',
      reviewed_at = now(),
      reviewed_by = p_reviewer_id,
      school_id = v_school.id
  where id = p_interest_id;

  return to_jsonb(v_school);
end;
$$;

revoke all on function public.approve_school_partnership(uuid, uuid) from public, anon, authenticated;
grant execute on function public.approve_school_partnership(uuid, uuid) to service_role;
