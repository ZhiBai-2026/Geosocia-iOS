-- ============================================================
-- Geosocia v1.4.1 迁移
-- 新增：用户头像、消息引用、@ 提醒；群主可改群名/群头像
-- 幂等，可重复执行
-- ============================================================

/* 1. 用户头像 */
alter table public.profiles add column if not exists avatar_url text;

/* 2. 消息引用与 @ 提醒 */
alter table public.messages add column if not exists reply_to_id text;
alter table public.messages add column if not exists mentions text[] not null default '{}';

/* 3. 会话更新权限：管理员或群主 */
drop policy if exists "chats admin update" on public.chats;
create policy "chats admin update"
  on public.chats for update to authenticated
  using (public.is_admin() or owner_id = auth.uid())
  with check (public.is_admin() or owner_id = auth.uid());

/* 4. 允许用户更新自己的头像列（schema 中仅授予了 name / bio） */
grant update (avatar_url) on public.profiles to authenticated;
