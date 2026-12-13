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
