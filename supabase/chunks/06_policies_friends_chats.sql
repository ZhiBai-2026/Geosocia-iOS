-- 06 · 好友关系与会话策略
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

drop policy if exists "chats read member" on public.chats;
create policy "chats read member"
  on public.chats for select to authenticated
  using (id = 'official' or auth.uid() = any (member_ids));

drop policy if exists "chats insert member" on public.chats;
create policy "chats insert member"
  on public.chats for insert to authenticated
  with check (kind = 'direct' and auth.uid() = any (member_ids));

drop policy if exists "chats admin update" on public.chats;
create policy "chats admin update"
  on public.chats for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());
