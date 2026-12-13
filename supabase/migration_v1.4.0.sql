-- ============================================================
-- Geosocia v1.4.0 迁移
-- 新增：群头像、三个全员群、管理员自动好友
-- 幂等，可重复执行
-- ============================================================

/* 1. 群头像 */
alter table public.chats add column if not exists avatar_url text;

/* 2. 三个全员群：所有注册用户自动加入，且客户端不提供退出入口 */
insert into public.chats (id, kind, member_ids, name, owner_id)
select
  v.id,
  'group',
  array(select p.id from public.profiles p),
  v.name,
  coalesce(
    (select p.id from public.profiles p where lower(p.username) = 'admin' limit 1),
    (select p.id from public.profiles p where p.is_admin order by p.created_at limit 1)
  )
from (
  values
    ('grp:youan', '幽暗市模拟人生'),
    ('grp:gongchuang', '共创市模拟人生'),
    ('grp:youchuang', '幽创市模拟人生')
) as v(id, name)
on conflict (id) do nothing;

/* 3. 新用户注册：自动加入全员群，并自动与所有管理员成为好友 */
create or replace function public.handle_new_profile_v140()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.chats
     set member_ids = array_append(member_ids, new.id)
   where id in ('grp:youan', 'grp:gongchuang', 'grp:youchuang')
     and not (new.id = any (member_ids));

  insert into public.friendships (a, b)
  select least(new.id, p.id), greatest(new.id, p.id)
  from public.profiles p
  where p.is_admin and p.id <> new.id
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists on_profile_created_v140 on public.profiles;
create trigger on_profile_created_v140
  after insert on public.profiles
  for each row execute function public.handle_new_profile_v140();

/* 4. 账号被提升为管理员时，补齐与所有用户的好友关系 */
create or replace function public.handle_admin_promoted_v140()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.friendships (a, b)
  select least(new.id, p.id), greatest(new.id, p.id)
  from public.profiles p
  where p.id <> new.id
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_profile_admin_v140 on public.profiles;
create trigger on_profile_admin_v140
  after update of is_admin on public.profiles
  for each row
  when (new.is_admin and not coalesce(old.is_admin, false))
  execute function public.handle_admin_promoted_v140();

/* 5. 历史数据补齐：管理员与所有现有用户互为好友 */
insert into public.friendships (a, b)
select least(p.id, a.id), greatest(p.id, a.id)
from public.profiles p
join public.profiles a on a.is_admin
where p.id <> a.id
on conflict do nothing;
