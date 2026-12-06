alter table public.modules
  add column if not exists image_alt text;

comment on column public.modules.image_alt is
  'Optional alternative text for the module image; empty text denotes a decorative image.';
