-- Geosocia 官方公告板
-- 在 Supabase 控制台 → SQL Editor 整段执行，可重复执行。
-- 前置条件：已执行 schema.sql，且存在 public.profiles 与 public.is_admin()。

/* 1. 公告与评论 */
create table if not exists public.boards (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 1 and 100),
  content text not null check (char_length(trim(content)) between 1 and 20000),
  author_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.board_comments (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.boards (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists boards_created_idx
  on public.boards (created_at desc);
create index if not exists board_comments_board_created_idx
  on public.board_comments (board_id, created_at);

/* 2. 开启 RLS */
alter table public.boards enable row level security;
alter table public.board_comments enable row level security;

/* 3. 所有人可阅读公告与评论，包括未登录访客 */
drop policy if exists "boards public read" on public.boards;
create policy "boards public read"
  on public.boards for select to anon, authenticated
  using (true);

drop policy if exists "board comments public read" on public.board_comments;
create policy "board comments public read"
  on public.board_comments for select to anon, authenticated
  using (true);

/* 4. 只有管理员可以发布、修改、删除公告 */
drop policy if exists "boards admin insert" on public.boards;
create policy "boards admin insert"
  on public.boards for insert to authenticated
  with check (public.is_admin() and author_id = auth.uid());

drop policy if exists "boards admin update" on public.boards;
create policy "boards admin update"
  on public.boards for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "boards admin delete" on public.boards;
create policy "boards admin delete"
  on public.boards for delete to authenticated
  using (public.is_admin());

/* 5. 登录用户只能以自己的身份发表评论 */
drop policy if exists "board comments user insert" on public.board_comments;
create policy "board comments user insert"
  on public.board_comments for insert to authenticated
  with check (author_id = auth.uid());

/* 6. API 权限：即便绕过前端按钮，数据库仍会拒绝越权写入 */
revoke all on public.boards from anon, authenticated;
revoke all on public.board_comments from anon, authenticated;
grant select on public.boards, public.board_comments to anon, authenticated;
grant insert, update, delete on public.boards to authenticated;
grant insert on public.board_comments to authenticated;
