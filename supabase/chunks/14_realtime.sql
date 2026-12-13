-- 14 · 实时订阅（消息、会话、好友、资料、已读、申请、拉黑）
do $$
declare
  t text;
begin
  foreach t in array array['profiles', 'friendships', 'chats', 'messages', 'chat_reads', 'friend_requests', 'blocks'] loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
