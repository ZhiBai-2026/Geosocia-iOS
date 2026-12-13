-- ============================================================
-- Geosocia v1.3.0 迁移
-- 1) 修复「3 分钟撤回」：改为服务端 RPC 判定时间窗口，避免 RLS
--    拦下 UPDATE 时静默失败（旧实现更新 0 行且不报错）。
-- 2) 本地 AI 为纯客户端功能，无需任何表结构变更。
-- 幂等，可重复执行。
-- ============================================================

/* 1. 补齐列（旧项目可能没跑过 v1.2.0 迁移） */
alter table public.messages add column if not exists recalled boolean not null default false;
alter table public.messages add column if not exists audio_url text;
alter table public.messages add column if not exists duration integer;

/* 2. 撤回策略：发送者 3 分钟内可更新 */
drop policy if exists "messages recall own" on public.messages;
create policy "messages recall own"
  on public.messages for update to authenticated
  using (sender_id = auth.uid() and created_at > now() - interval '3 minutes')
  with check (sender_id = auth.uid());

revoke update on public.messages from anon, authenticated;
grant update (recalled, text, image_url, audio_url, duration) on public.messages to authenticated;

/* 3. 撤回 RPC：一切都是服务端判定的 */
create or replace function public.recall_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  m public.messages;
begin
  if auth.uid() is null then
    raise exception '未登录';
  end if;

  select * into m from public.messages where id = p_message_id;
  if m.id is null then
    raise exception '消息不存在';
  end if;

  if m.recalled then
    return;
  end if;

  if m.sender_id <> auth.uid() then
    raise exception '只能撤回自己的消息';
  end if;

  if m.created_at <= now() - interval '3 minutes' then
    raise exception '超过 3 分钟，无法撤回';
  end if;

  update public.messages
     set recalled = true,
         text = null,
         image_url = null,
         audio_url = null,
         duration = null
   where id = p_message_id;
end;
$$;

revoke all on function public.recall_message(uuid) from public, anon;
grant execute on function public.recall_message(uuid) to authenticated;

/* 4. 让前端能实时看到撤回（若已开启 Realtime，忽略报错即可） */
do $$
begin
  begin
    alter publication supabase_realtime add table public.messages;
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
end $$;
