-- 07 · 消息与已读策略
drop policy if exists "messages read member" on public.messages;
create policy "messages read member"
  on public.messages for select to authenticated
  using (public.is_chat_member(chat_id));

drop policy if exists "messages insert own" on public.messages;
create policy "messages insert own"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_chat_member(chat_id)
    and not public.is_muted(chat_id)
    and not public.is_blocked_in_chat(chat_id)
  );

drop policy if exists "reads own" on public.chat_reads;
create policy "reads own"
  on public.chat_reads for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
