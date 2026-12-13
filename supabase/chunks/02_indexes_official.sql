-- 02 · 索引 + 官方交流群初始数据
create unique index if not exists profiles_username_lower_key
  on public.profiles (lower(username));

create index if not exists messages_chat_created_idx
  on public.messages (chat_id, created_at);

insert into public.chats (id, kind, member_ids)
values ('official', 'group', '{}')
on conflict (id) do nothing;
