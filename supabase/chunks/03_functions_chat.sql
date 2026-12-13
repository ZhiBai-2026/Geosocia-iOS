-- 03 · 辅助函数：管理员、禁言、会话成员
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = auth.uid()),
    false
  );
$$;

create or replace function public.is_muted(target_chat text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.chats c
    where c.id = target_chat
      and auth.uid() = any (c.muted_ids)
  );
$$;

create or replace function public.is_chat_member(target_chat text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.chats c
    where c.id = target_chat
      and (
        (c.id = 'official' and auth.uid() is not null)
        or auth.uid() = any (c.member_ids)
      )
  );
$$;
