-- 11 · RPC：接受 / 拒绝好友申请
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

revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
