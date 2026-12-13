-- 12 · RPC：拉黑 / 解除拉黑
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

revoke all on function public.block_user(uuid) from public, anon;
revoke all on function public.unblock_user(uuid) from public, anon;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
