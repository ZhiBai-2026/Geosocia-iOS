-- 04 · 辅助函数：好友关系、拉黑判断
create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.friendships f
    where f.a = least(p_a, p_b)
      and f.b = greatest(p_a, p_b)
  );
$$;

create or replace function public.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

create or replace function public.is_blocked_in_chat(target_chat text)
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
      and c.kind = 'direct'
      and auth.uid() = any (c.member_ids)
      and exists (
        select 1
        from public.blocks b
        where (b.blocker_id = c.member_ids[1] and b.blocked_id = c.member_ids[2])
           or (b.blocker_id = c.member_ids[2] and b.blocked_id = c.member_ids[1])
      )
  );
$$;
