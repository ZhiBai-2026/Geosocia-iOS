-- 01 · 建表（用户、好友关系、会话、消息、已读、好友申请、拉黑）
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null,
  code text not null unique check (code ~ '^[0-9]{6}$'),
  name text not null default '',
  bio text not null default '',
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.friendships (
  a uuid not null references public.profiles (id) on delete cascade,
  b uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  constraint friendships_order check (a < b)
);

create table if not exists public.chats (
  id text primary key,
  kind text not null check (kind in ('direct', 'group')),
  member_ids uuid[] not null default '{}',
  muted_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.chats
  add column if not exists muted_ids uuid[] not null default '{}';

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id text not null references public.chats (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('text', 'image')),
  text text,
  image_url text,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  chat_id text not null references public.chats (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, chat_id)
);

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (from_id, to_id),
  check (from_id <> to_id)
);

create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
