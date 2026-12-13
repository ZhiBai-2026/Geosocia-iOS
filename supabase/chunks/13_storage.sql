-- 13 · 图片存储桶（公开读取，登录用户可上传）
insert into storage.buckets (id, name, public)
values ('chat-images', 'chat-images', true)
on conflict (id) do nothing;

drop policy if exists "chat images are readable" on storage.objects;
create policy "chat images are readable"
  on storage.objects for select
  using (bucket_id = 'chat-images');

drop policy if exists "chat images upload" on storage.objects;
create policy "chat images upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-images');
