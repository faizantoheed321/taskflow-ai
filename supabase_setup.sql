-- =========================================================================
-- TaskFlow AI - Complete Production Database Schema (Idempotent & Safe)
-- Run this entire script in: Supabase Dashboard -> SQL Editor -> New Query
-- =========================================================================

-- 1. Extensions
create extension if not exists "uuid-ossp";

-- =========================================================================
-- 2. Profiles Table & Security
-- =========================================================================
create table if not exists public.profiles (
  id uuid references auth.users on delete cascade primary key,
  username text,
  full_name text,
  email text,
  bio text,
  avatar_url text,
  is_leader boolean default false not null,
  role text check (role in ('leader', 'member')) default 'member' not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Safely add any missing columns if upgrading an existing Supabase table
alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists is_leader boolean default false not null;
alter table public.profiles add column if not exists role text default 'member' not null;
alter table public.profiles add column if not exists updated_at timestamp with time zone default timezone('utc'::text, now()) not null;

-- Backfill any existing rows with missing username before creating unique index
update public.profiles
set username = 'user_' || substr(replace(id::text, '-', ''), 1, 6)
where username is null or trim(username) = '';

-- Case-insensitive unique index on username
create unique index if not exists profiles_lower_username_idx
  on public.profiles (lower(username));

alter table public.profiles enable row level security;

drop policy if exists "Profiles are viewable by everyone" on public.profiles;
create policy "Profiles are viewable by everyone" on public.profiles
  for select using (true);

drop policy if exists "Users can insert their own profile" on public.profiles;
create policy "Users can insert their own profile" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

-- RPC: Check username availability (optionally exclude current user)
create or replace function public.is_username_available(
  input_username text,
  exclude_user_id uuid default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if input_username is null or char_length(trim(input_username)) < 3 then
    return false;
  end if;

  return not exists (
    select 1
    from public.profiles p
    where lower(p.username) = lower(trim(input_username))
      and (exclude_user_id is null or p.id <> exclude_user_id)
  );
end;
$$;

grant execute on function public.is_username_available(text, uuid) to anon, authenticated;

-- RPC: Search Users for project member invites
create or replace function public.search_users(search_query text default '')
returns table (
  id uuid,
  username text,
  full_name text,
  email text,
  avatar_url text,
  is_leader boolean,
  role text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  q text := trim(coalesce(search_query, ''));
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  return query
  select p.id, p.username, p.full_name, p.email, p.avatar_url, p.is_leader, p.role
  from public.profiles p
  where q = ''
     or p.username ilike '%' || q || '%'
     or p.full_name ilike '%' || q || '%'
     or p.email ilike '%' || q || '%'
  order by p.is_leader asc, p.full_name asc nulls last, p.username asc
  limit 25;
end;
$$;

grant execute on function public.search_users(text) to authenticated;

-- Trigger: Auto-create / sync profile on auth.users insert
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_raw_username text;
  v_username text;
  v_fullname text;
  v_is_leader boolean;
  v_role text;
begin
  v_raw_username := lower(trim(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    split_part(new.email, '@', 1)
  )));
  v_username := regexp_replace(v_raw_username, '[^a-z0-9_]', '_', 'g');
  if char_length(v_username) < 3 then
    v_username := v_username || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  if exists (select 1 from public.profiles where lower(username) = lower(v_username) and id <> new.id) then
    v_username := v_username || '_' || substr(replace(new.id::text, '-', ''), 1, 4);
  end if;

  v_fullname := coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), v_username);
  v_is_leader := coalesce((new.raw_user_meta_data ->> 'is_leader')::boolean, false);
  v_role := case when v_is_leader then 'leader' else 'member' end;

  insert into public.profiles (id, username, full_name, email, avatar_url, is_leader, role)
  values (
    new.id,
    v_username,
    v_fullname,
    new.email,
    new.raw_user_meta_data ->> 'avatar_url',
    v_is_leader,
    v_role
  )
  on conflict (id) do update
  set
    full_name = excluded.full_name,
    email = excluded.email,
    is_leader = excluded.is_leader,
    role = excluded.role,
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
-- 4. Projects & Project Members Tables (Non-Recursive RLS Helpers)
-- =========================================================================
create table if not exists public.projects (
  id uuid default uuid_generate_v4() primary key,
  title text not null,
  description text,
  owner_id uuid references public.profiles(id) on delete cascade not null,
  status text check (status in ('active', 'completed')) default 'active' not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.projects add column if not exists title text;
alter table public.projects add column if not exists description text;
alter table public.projects add column if not exists owner_id uuid references public.profiles(id) on delete cascade;
alter table public.projects add column if not exists status text default 'active' not null;
alter table public.projects add column if not exists created_at timestamp with time zone default timezone('utc'::text, now()) not null;
alter table public.projects add column if not exists updated_at timestamp with time zone default timezone('utc'::text, now()) not null;

alter table public.projects enable row level security;

create table if not exists public.project_members (
  id uuid default uuid_generate_v4() primary key,
  project_id uuid references public.projects(id) on delete cascade not null,
  user_id uuid references public.profiles(id) on delete cascade not null,
  role text check (role in ('leader', 'member')) default 'member' not null,
  invite_status text check (invite_status in ('accepted')) default 'accepted' not null,
  joined_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique(project_id, user_id)
);

alter table public.project_members enable row level security;

-- Helper functions (SECURITY DEFINER breaks RLS circular recursion)
create or replace function public.is_project_owner(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from public.projects pr
    where pr.id = p_project_id and pr.owner_id = p_user_id
  );
$$;

create or replace function public.is_project_member(p_project_id uuid, p_user_id uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (
    select 1 from public.project_members pm
    where pm.project_id = p_project_id and pm.user_id = p_user_id
  );
$$;

grant execute on function public.is_project_owner(uuid, uuid) to authenticated;
grant execute on function public.is_project_member(uuid, uuid) to authenticated;

-- Projects RLS
drop policy if exists "Users can view projects they own or belong to" on public.projects;
create policy "Users can view projects they own or belong to" on public.projects
  for select using (
    owner_id = auth.uid()
    or public.is_project_member(id, auth.uid())
  );

drop policy if exists "Leaders can create projects" on public.projects;
create policy "Leaders can create projects" on public.projects
  for insert with check (
    owner_id = auth.uid()
    and exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.is_leader = true
    )
  );

drop policy if exists "Project owners can update their projects" on public.projects;
create policy "Project owners can update their projects" on public.projects
  for update using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "Project owners can delete their projects" on public.projects;
create policy "Project owners can delete their projects" on public.projects
  for delete using (owner_id = auth.uid());

-- Project Members RLS
drop policy if exists "Members can view project members" on public.project_members;
create policy "Members can view project members" on public.project_members
  for select using (
    public.is_project_owner(project_id, auth.uid())
    or public.is_project_member(project_id, auth.uid())
  );

drop policy if exists "Project owners can add members" on public.project_members;
create policy "Project owners can add members" on public.project_members
  for insert with check (
    public.is_project_owner(project_id, auth.uid())
  );

drop policy if exists "Project owners can remove members" on public.project_members;
create policy "Project owners can remove members" on public.project_members
  for delete using (
    public.is_project_owner(project_id, auth.uid())
  );

-- =========================================================================
-- 5. Tasks & AI Messages Tables
-- =========================================================================
create table if not exists public.tasks (
  id uuid default uuid_generate_v4() primary key,
  project_id uuid references public.projects(id) on delete cascade not null,
  title text not null,
  description text,
  assignee_id uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete cascade not null,
  status text check (status in ('todo', 'in_progress', 'done')) default 'todo' not null,
  priority text check (priority in ('low', 'medium', 'high', 'urgent')) default 'medium' not null,
  due_date timestamp with time zone,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.tasks add column if not exists project_id uuid references public.projects(id) on delete cascade;
alter table public.tasks add column if not exists title text;
alter table public.tasks add column if not exists description text;
alter table public.tasks add column if not exists assignee_id uuid references public.profiles(id) on delete set null;
alter table public.tasks add column if not exists created_by uuid references public.profiles(id) on delete cascade;
alter table public.tasks add column if not exists status text default 'todo' not null;
alter table public.tasks add column if not exists priority text default 'medium' not null;
alter table public.tasks add column if not exists due_date timestamp with time zone;
alter table public.tasks add column if not exists created_at timestamp with time zone default timezone('utc'::text, now()) not null;
alter table public.tasks add column if not exists updated_at timestamp with time zone default timezone('utc'::text, now()) not null;

alter table public.tasks enable row level security;

drop policy if exists "Project members can view tasks" on public.tasks;
create policy "Project members can view tasks" on public.tasks
  for select using (
    public.is_project_owner(project_id, auth.uid())
    or public.is_project_member(project_id, auth.uid())
  );

drop policy if exists "Leaders can create tasks" on public.tasks;
create policy "Leaders can create tasks" on public.tasks
  for insert with check (
    public.is_project_owner(project_id, auth.uid())
    and created_by = auth.uid()
  );

drop policy if exists "Leaders or assignees can update tasks" on public.tasks;
create policy "Leaders or assignees can update tasks" on public.tasks
  for update using (
    public.is_project_owner(project_id, auth.uid())
    or assignee_id = auth.uid()
  );

drop policy if exists "Leaders can delete tasks" on public.tasks;
create policy "Leaders can delete tasks" on public.tasks
  for delete using (
    public.is_project_owner(project_id, auth.uid())
  );

create table if not exists public.ai_messages (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  project_id uuid references public.projects(id) on delete cascade,
  role text check (role in ('user', 'assistant')) not null,
  content text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table public.ai_messages add column if not exists project_id uuid references public.projects(id) on delete cascade;

alter table public.ai_messages enable row level security;

drop policy if exists "Users can view their own ai messages" on public.ai_messages;
create policy "Users can view their own ai messages" on public.ai_messages
  for select using (auth.uid() = user_id);

drop policy if exists "Users can create their own ai messages" on public.ai_messages;
create policy "Users can create their own ai messages" on public.ai_messages
  for insert with check (auth.uid() = user_id);