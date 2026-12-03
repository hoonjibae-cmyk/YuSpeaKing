-- Online program ownership is independent of the Student Card homeroom.
-- This existing RLS-protected table remains server-only; no grants are added.
alter table public.class_links
  add column if not exists online_teacher_id uuid references public.teachers(id) on delete restrict;
create index if not exists class_links_online_teacher_idx
  on public.class_links(online_teacher_id) where online_teacher_id is not null;
comment on column public.class_links.online_teacher_id is
  'Explicit online program main teacher. Null follows Student Card. Set only by an administrator; roster synchronization must preserve it.';
