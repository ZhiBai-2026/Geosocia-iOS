-- 08 · 好友申请与拉黑策略
drop policy if exists "friend requests read own" on public.friend_requests;
create policy "friend requests read own"
  on public.friend_requests for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid());

drop policy if exists "blocks read own" on public.blocks;
create policy "blocks read own"
  on public.blocks for select to authenticated
  using (blocker_id = auth.uid() or blocked_id = auth.uid());

grant select on public.friend_requests, public.blocks to authenticated;
