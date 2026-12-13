-- ============================================================
-- Geosocia v1.3.15 迁移
-- 1) 账号封禁与违规计数
-- 2) 违禁词命中登记（首次警告，第二次封禁 12 小时）
-- 3) 管理员封禁 / 解封 RPC
-- 4) 封禁期间禁止发送消息
-- 幂等：可重复执行
-- ============================================================

-- ---------- 字段 ----------
alter table public.profiles
  add column if not exists violation_count integer not null default 0;

alter table public.profiles
  add column if not exists banned_until timestamptz;

create index if not exists profiles_banned_idx
  on public.profiles (banned_until)
  where banned_until is not null;

-- ---------- 工具函数：当前用户是否为管理员 ----------
create or replace function public.is_current_admin()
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

-- ---------- 违规登记 ----------
-- 命中违禁词后由客户端调用；累计第 2 次起自动封禁 12 小时。
create or replace function public.register_violation(
  p_word text default '',
  p_category text default ''
)
returns table (violation_count integer, banned_until timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_count integer;
  v_until timestamptz;
begin
  if v_uid is null then
    raise exception '未登录';
  end if;

  update public.profiles
     set violation_count = coalesce(violation_count, 0) + 1
   where id = v_uid
   returning profiles.violation_count into v_count;

  if v_count is null then
    raise exception '账号资料缺失';
  end if;

  if v_count >= 2 then
    v_until := now() + interval '12 hours';
    update public.profiles
       set banned_until = v_until
     where id = v_uid;
  else
    select p.banned_until into v_until
      from public.profiles p
     where p.id = v_uid;
  end if;

  return query select v_count, v_until;
end;
$$;

-- ---------- 管理员封禁 / 解封 ----------
create or replace function public.admin_ban_user(
  actor_id uuid,
  target_id uuid,
  until_ms bigint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_admin boolean;
  v_target_admin boolean;
begin
  select coalesce(p.is_admin, false) into v_is_admin
    from public.profiles p
   where p.id = actor_id;

  if not coalesce(v_is_admin, false) or auth.uid() is distinct from actor_id then
    raise exception '只有管理员可以封禁账号';
  end if;

  if actor_id = target_id then
    raise exception '不能封禁自己';
  end if;

  select coalesce(p.is_admin, false) into v_target_admin
    from public.profiles p
   where p.id = target_id;

  if v_target_admin is null then
    raise exception '用户不存在';
  end if;

  if v_target_admin then
    raise exception '不能封禁管理员账号';
  end if;

  update public.profiles
     set banned_until = case
       when until_ms is null or until_ms <= 0 then null
       else to_timestamp(until_ms / 1000.0)
     end
   where id = target_id;
end;
$$;

-- ---------- 封禁期间禁止发消息 ----------
create or replace function public.reject_banned_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_until timestamptz;
begin
  select p.banned_until into v_until
    from public.profiles p
   where p.id = new.sender_id;

  if v_until is not null and v_until > now() then
    raise exception '账号已被封禁，暂时无法发送消息';
  end if;

  return new;
end;
$$;

drop trigger if exists messages_reject_banned on public.messages;
create trigger messages_reject_banned
  before insert on public.messages
  for each row execute function public.reject_banned_message();

-- ---------- 权限 ----------
revoke all on function public.register_violation(text, text) from public;
grant execute on function public.register_violation(text, text) to authenticated;

revoke all on function public.admin_ban_user(uuid, uuid, bigint) from public;
grant execute on function public.admin_ban_user(uuid, uuid, bigint) to authenticated;

-- 允许用户读取自己的封禁状态（profiles 已有公开读策略时此段无副作用）
comment on column public.profiles.banned_until is '账号封禁截止时间，NULL 表示未封禁';
comment on column public.profiles.violation_count is '违禁词命中累计次数';
