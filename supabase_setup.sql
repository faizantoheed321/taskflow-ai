-- =========================================================================
-- TaskFlow AI - Complete Supabase Backend Setup & Schema
-- =========================================================================

-- 1. Enable UUID Extension
create extension if not exists "uuid-ossp";

-- =========================================================================
-- 2. Profiles Table & Security
-- =========================================================================
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  username text not null,
  full_name text,
  bio text,
  avatar_url text,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  constraint username_length check (char_length(username) >= 3)
);

-- Case-insensitive unique index on username
create unique index if not exists profiles_lower_username_idx on public.profiles (lower(username));

-- Enable RLS on profiles
alter table public.profiles enable row level security;

create policy "Profiles are viewable by everyone" on public.profiles
  for select using (true);

create policy "Users can insert their own profile" on public.profiles
  for insert with check (auth.uid() = id);

create policy "Users can update their own profile" on public.profiles
  for update using (auth.uid() = id);


-- RPC function to check username availability (Security Definer)
create or replace function public.is_username_available(input_username text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return not exists (
    select 1 from public.profiles
    where lower(username) = lower(trim(input_username))
  );
end;
$$;


-- Trigger to automatically create profile on sign up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_username text;
  v_fullname text;
begin
  v_username := coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1));
  v_fullname := coalesce(new.raw_user_meta_data ->> 'full_name', v_username);

  insert into public.profiles (id, username, full_name, avatar_url)
  values (
    new.id,
    v_username,
    v_fullname,
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do update
  set 
    username = excluded.username,
    full_name = excluded.full_name,
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();


-- =========================================================================
-- 3. Storage Bucket: avatars
-- =========================================================================
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

-- Storage RLS Policies for avatars bucket
drop policy if exists "Avatar images are publicly accessible" on storage.objects;
create policy "Avatar images are publicly accessible" on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists "Users can upload their own avatar" on storage.objects;
create policy "Users can upload their own avatar" on storage.objects
  for insert with check (
    bucket_id = 'avatars' 
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users can update their own avatar" on storage.objects;
create policy "Users can update their own avatar" on storage.objects
  for update using (
    bucket_id = 'avatars' 
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "Users can delete their own avatar" on storage.objects;
create policy "Users can delete their own avatar" on storage.objects
  for delete using (
    bucket_id = 'avatars' 
    and auth.uid()::text = (storage.foldername(name))[1]
  );


-- =========================================================================
-- 4. Tasks Table & AI Messages Table
-- =========================================================================
create table if not exists public.tasks (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  title text not null,
  description text,
  status text check (status in ('todo', 'in_progress', 'done')) default 'todo' not null,
  priority text check (priority in ('low', 'medium', 'high', 'urgent')) default 'medium' not null,
  due_date timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.tasks enable row level security;

create policy "Users can view their own tasks" on public.tasks
  for select using (auth.uid() = user_id);

create policy "Users can create their own tasks" on public.tasks
  for insert with check (auth.uid() = user_id);

create policy "Users can update their own tasks" on public.tasks
  for update using (auth.uid() = user_id);

create policy "Users can delete their own tasks" on public.tasks
  for delete using (auth.uid() = user_id);


create table if not exists public.ai_messages (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete cascade not null,
  role text check (role in ('user', 'assistant')) not null,
  content text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.ai_messages enable row level security;

create policy "Users can view their own ai messages" on public.ai_messages
  for select using (auth.uid() = user_id);

create policy "Users can create their own ai messages" on public.ai_messages
  for insert with check (auth.uid() = user_id);
