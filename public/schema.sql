-- ============================================================
-- Geosocia · Supabase 数据库初始化脚本
-- 在 Supabase 控制台 → SQL Editor 中整段执行一次即可。
-- 执行前请在 Authentication → Providers 中关闭 “Confirm email”。
-- ============================================================

create extension if not exists pgcrypto;

/* ------------------------------------------------------------ */
/* 表结构                                                        */
/* ------------------------------------------------------------ */

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  code text not null unique check (code ~ '^[0-9]{6}$'),
  name text not null default '',
  bio text not null default '',
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username));

create table if not exists public.friendships (
  a uuid not null references public.profiles (id) on delete cascade,
  b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  constraint friendships_order check (a < b)
);

create table if not exists public.chats (
  id text primary key,
  kind text not null check (kind in ('direct', 'group')),
  member_ids uuid[] not null default '{}',
  muted_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.chats
  add column if not exists muted_ids uuid[] not null default '{}';

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id text not null references public.chats (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('text', 'image')),
  text text,
  image_url text,
  created_at timestamptz not null default now()
);

create index if not exists messages_chat_created_idx
  on public.messages (chat_id, created_at);

create table if not exists public.chat_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  chat_id text not null references public.chats (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, chat_id)
);

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (from_id, to_id),
  check (from_id <> to_id)
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

/* 官方交流群（所有登录用户默认可读） */
insert into public.chats (id, kind, member_ids)
values ('official', 'group', '{}')
on conflict (id) do nothing;

/* ------------------------------------------------------------ */
/* 辅助函数                                                       */
/* ------------------------------------------------------------ */

/* 判断当前用户是否为管理员 */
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

/* 判断当前用户是否在某个会话中被禁言 */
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

/* 判断当前用户是否属于某个会话 */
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

/* 判断两人是否为好友 */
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

/* 判断两人之间是否存在拉黑关系（任一方向） */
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

/* 判断当前用户所在私聊是否因拉黑而禁止发言 */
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

/* ------------------------------------------------------------ */
/* 行级安全（RLS）                                                */
/* ------------------------------------------------------------ */

alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.chat_reads enable row level security;
alter table public.friend_requests enable row level security;
alter table public.blocks enable row level security;

/* profiles：登录后可读全部资料；只能写自己的行，且不能自封管理员 */
drop policy if exists "profiles are readable" on public.profiles;
create policy "profiles are readable"
  on public.profiles for select
  using (true);

drop policy if exists "profiles insert self" on public.profiles;
create policy "profiles insert self"
  on public.profiles for insert to authenticated
  with check (auth.uid() = id and is_admin = false);

drop policy if exists "profiles update self" on public.profiles;
create policy "profiles update self"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

/* 名称与简介可改，is_admin 由触发器维护 */
revoke update on public.profiles from anon, authenticated;
grant update (name, bio) on public.profiles to authenticated;
grant insert, select on public.profiles to authenticated;
grant select on public.profiles to anon;

/* friendships */
drop policy if exists "friendships read own" on public.friendships;
create policy "friendships read own"
  on public.friendships for select to authenticated
  using (auth.uid() = a or auth.uid() = b);

drop policy if exists "friendships insert own" on public.friendships;
create policy "friendships insert own"
  on public.friendships for insert to authenticated
  with check (auth.uid() = a or auth.uid() = b);

drop policy if exists "friendships delete own" on public.friendships;
create policy "friendships delete own"
  on public.friendships for delete to authenticated
  using (auth.uid() = a or auth.uid() = b);

/* chats */
drop policy if exists "chats read member" on public.chats;
create policy "chats read member"
  on public.chats for select to authenticated
  using (id = 'official' or auth.uid() = any (member_ids));

drop policy if exists "chats insert member" on public.chats;
create policy "chats insert member"
  on public.chats for insert to authenticated
  with check (kind = 'direct' and auth.uid() = any (member_ids));

/* 仅管理员可以更新会话（目前用于禁言名单） */
drop policy if exists "chats admin update" on public.chats;
create policy "chats admin update"
  on public.chats for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

/* messages */
drop policy if exists "messages read member" on public.messages;
create policy "messages read member"
  on public.messages for select to authenticated
  using (public.is_chat_member(chat_id));

drop policy if exists "messages insert own" on public.messages;
create policy "messages insert own"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_chat_member(chat_id)
    and not public.is_muted(chat_id)
    and not public.is_blocked_in_chat(chat_id)
  );

/* chat_reads：仅自己的已读记录 */
drop policy if exists "reads own" on public.chat_reads;
create policy "reads own"
  on public.chat_reads for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

/* friend_requests：只能看到与自己相关的申请，写入统一走 RPC */
drop policy if exists "friend requests read own" on public.friend_requests;
create policy "friend requests read own"
  on public.friend_requests for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid());

/* blocks：可以看到与自己相关的拉黑记录，写入统一走 RPC */
drop policy if exists "blocks read own" on public.blocks;
create policy "blocks read own"
  on public.blocks for select to authenticated
  using (blocker_id = auth.uid() or blocked_id = auth.uid());

grant select on public.friend_requests, public.blocks to authenticated;

/* ------------------------------------------------------------ */
/* 触发器：admin 自动成为管理员并发送官方群欢迎语                  */
/* ------------------------------------------------------------ */

create or replace function public.handle_new_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(new.username) = 'admin' then
    update public.profiles set is_admin = true where id = new.id;

    insert into public.messages (chat_id, sender_id, kind, text, created_at)
    values
      ('official', new.id, 'text', '欢迎来到 Geosocia 官方交流群。', now() - interval '2 minutes'),
      ('official', new.id, 'text', '所有注册用户会自动加入本群，请友善交流，勿发布广告与违规内容。', now() - interval '1 minute');
  end if;
  return new;
end;
$$;

drop trigger if exists on_profile_created on public.profiles;
create trigger on_profile_created
  after insert on public.profiles
  for each row execute function public.handle_new_profile();

/* ------------------------------------------------------------ */
/* 好友申请 / 拉黑 RPC                                            */
/* ------------------------------------------------------------ */

create or replace function public.send_friend_request(target_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  target public.profiles%rowtype;
  reverse_req public.friend_requests%rowtype;
  new_id uuid;
begin
  if me is null then raise exception '请先登录'; end if;

  select * into target from public.profiles where code = target_code;
  if target.id is null then raise exception '未找到该用户，请检查用户码'; end if;
  if target.id = me then raise exception '不能添加自己为好友'; end if;
  if public.are_friends(me, target.id) then raise exception '你们已经是好友了'; end if;
  if public.is_blocked_between(me, target.id) then raise exception '无法添加该用户'; end if;

  select * into reverse_req
  from public.friend_requests r
  where r.from_id = target.id and r.to_id = me;

  if reverse_req.id is not null then
    insert into public.friendships (a, b)
    values (least(me, target.id), greatest(me, target.id))
    on conflict do nothing;
    delete from public.friend_requests where id = reverse_req.id;
    return reverse_req.id;
  end if;

  if exists (
    select 1 from public.friend_requests r
    where r.from_id = me and r.to_id = target.id
  ) then
    raise exception '好友申请已发送，请等待对方同意';
  end if;

  insert into public.friend_requests (from_id, to_id)
  values (me, target.id)
  returning id into new_id;

  return new_id;
end;
$$;

create or replace function public.respond_friend_request(request_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  req public.friend_requests%rowtype;
begin
  if me is null then raise exception '请先登录'; end if;

  select * into req
  from public.friend_requests r
  where r.id = request_id and r.to_id = me;

  if req.id is null then raise exception '申请不存在或已处理'; end if;

  if p_accept then
    if public.is_blocked_between(me, req.from_id) then
      raise exception '无法添加该用户';
    end if;
    insert into public.friendships (a, b)
    values (least(me, req.from_id), greatest(me, req.from_id))
    on conflict do nothing;
  end if;

  delete from public.friend_requests where id = request_id;
end;
$$;

create or replace function public.block_user(target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception '请先登录'; end if;
  if target_id = me then raise exception '不能拉黑自己'; end if;
  if not exists (select 1 from public.profiles where id = target_id) then
    raise exception '用户不存在';
  end if;

  insert into public.blocks (blocker_id, blocked_id)
  values (me, target_id)
  on conflict do nothing;

  delete from public.friendships
  where a = least(me, target_id) and b = greatest(me, target_id);

  delete from public.friend_requests
  where (from_id = me and to_id = target_id)
     or (from_id = target_id and to_id = me);
end;
$$;

create or replace function public.unblock_user(target_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception '请先登录'; end if;
  delete from public.blocks
  where blocker_id = auth.uid() and blocked_id = target_id;
end;
$$;

revoke all on function public.send_friend_request(text) from public, anon;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke all on function public.block_user(uuid) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;

/* ------------------------------------------------------------ */
/* 图片存储桶（公开读取，登录用户可上传）                          */
/* ------------------------------------------------------------ */

insert into storage.buckets (id, name, public)
values ('chat-images', 'chat-images', true)
on conflict (id) do nothing;

drop policy if exists "chat images are readable" on storage.objects;
create policy "chat images are readable"
  on storage.objects for select
  using (bucket_id = 'chat-images');

drop policy if exists "chat images upload" on storage.objects;
create policy "chat images upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-images');

/* ------------------------------------------------------------ */
/* 实时订阅（消息、会话、好友、资料、已读）                         */
/* ------------------------------------------------------------ */

do $$
declare
  t text;
begin
  foreach t in array array['profiles', 'friendships', 'chats', 'messages', 'chat_reads', 'friend_requests', 'blocks'] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;


-- ============================================================
-- Geosocia v1.2.0 迁移
-- 新增：消息撤回、语音消息、自定义群聊、群管理（全体禁言/管理员）
-- 幂等，可重复执行
-- ============================================================

/* 1. 新列 */
alter table public.chats add column if not exists name text;
alter table public.chats add column if not exists owner_id uuid references public.profiles (id) on delete set null;
alter table public.chats add column if not exists all_muted boolean not null default false;

alter table public.messages add column if not exists recalled boolean not null default false;
alter table public.messages add column if not exists audio_url text;
alter table public.messages add column if not exists duration integer;

/* 2. 允许 voice 消息类型 */
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.messages'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%kind%'
  loop
    execute format('alter table public.messages drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.messages
  add constraint messages_kind_check check (kind in ('text', 'image', 'voice'));

/* 3. 禁言判断：支持全体禁言（管理员 / 群主除外） */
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
      and (
        auth.uid() = any (coalesce(c.muted_ids, '{}'))
        or (
          c.all_muted = true
          and not (public.is_admin() or c.owner_id = auth.uid())
        )
      )
  );
$$;

/* 4. 会话策略：允许用户创建群聊；管理员或群主可更新 */
drop policy if exists "chats insert member" on public.chats;
create policy "chats insert member"
  on public.chats for insert to authenticated
  with check (
    (kind = 'direct' and auth.uid() = any (member_ids))
    or (kind = 'group' and auth.uid() = owner_id and auth.uid() = any (member_ids))
  );

drop policy if exists "chats admin update" on public.chats;
create policy "chats manage"
  on public.chats for update to authenticated
  using (public.is_admin() or owner_id = auth.uid())
  with check (public.is_admin() or owner_id = auth.uid());

/* 5. 消息撤回策略：发送者 3 分钟内可更新 */
drop policy if exists "messages recall own" on public.messages;
create policy "messages recall own"
  on public.messages for update to authenticated
  using (sender_id = auth.uid() and created_at > now() - interval '3 minutes')
  with check (sender_id = auth.uid());

revoke update on public.messages from anon, authenticated;
grant update (recalled, text, image_url, audio_url, duration) on public.messages to authenticated;

/* 6. 设置管理员 RPC（仅管理员可调用） */
create or replace function public.set_user_admin(target_id uuid, make_admin boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception '只有管理员可以设置管理员';
  end if;
  if target_id = auth.uid() then
    raise exception '不能修改自己的管理员状态';
  end if;
  update public.profiles set is_admin = make_admin where id = target_id;
end;
$$;

revoke all on function public.set_user_admin(uuid, boolean) from public, anon;
grant execute on function public.set_user_admin(uuid, boolean) to authenticated;
