-- 09 · admin 自动成为管理员并发送官方群欢迎语
create or replace function public.handle_new_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(new.username) = 'admin' then
    update public.profiles set is_admin = true where id = new.id;

    insert into public.messages (chat_id, sender_id, kind, text, created_at)
    values
      ('official', new.id, 'text', '欢迎来到 Geosocia 官方交流群。', now() - interval '2 minutes'),
      ('official', new.id, 'text', '所有注册用户会自动加入本群，请友善交流，勿发布广告与违规内容。', now() - interval '1 minute');
  end if;
  return new;
end;
$$;

drop trigger if exists on_profile_created on public.profiles;
create trigger on_profile_created
  after insert on public.profiles
  for each row execute function public.handle_new_profile();
