create table public.school_private_course_conversations (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.school_private_courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint school_private_course_conversations_course_student_key unique (course_id, student_id)
);

create index idx_school_private_course_conversations_student_updated
  on public.school_private_course_conversations(student_id, updated_at desc);

create table public.school_private_course_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.school_private_course_conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index idx_school_private_course_messages_conversation_created
  on public.school_private_course_messages(conversation_id, created_at desc);

create index idx_school_private_course_messages_unread
  on public.school_private_course_messages(conversation_id, sender_id)
  where read_at is null;

alter table public.school_private_course_conversations enable row level security;
alter table public.school_private_course_messages enable row level security;

revoke all on public.school_private_course_conversations from public, anon, authenticated;
revoke all on public.school_private_course_messages from public, anon, authenticated;
grant all on public.school_private_course_conversations to service_role;
grant all on public.school_private_course_messages to service_role;
