-- 10 · RPC：发送好友申请（对方也已申请时自动成为好友）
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

revoke all on function public.send_friend_request(text) from public, anon;
grant execute on function public.send_friend_request(text) to authenticated;
