# TaskFlow AI — Full-Stack Project & Team Management App

A project management web application paired with an action-capable **AI Copilot** (Google Gemini + Supabase Edge Functions), built by Faizan Toheed.

## Folder Structure (Where Every File Goes)

```
taskflow-ai/
├── index.html                           # Main Workspace, Projects, Kanban & AI Copilot UI
├── signup.html                          # Sign In / Create Account (with Leader Yes/No)
├── profile.html                         # Profile Picture, Role Toggle & Password Settings
├── supabase-config.js                   # Shared Supabase client & Edge Function URL
├── supabase_setup.sql                   # Idempotent DB schema, non-recursive RLS & RPCs
├── package.json                         # Scripts (includes npm run seed:demo)
├── .env.example                         # Template for local .env (do not commit .env)
├── .gitignore                           # Excludes .env, node_modules, etc.
├── README.md
├── scripts/
│   └── seed_demo_users.mjs              # Seeds demo team members: User A, B, and C
└── supabase/
    └── functions/
        └── ai-copilot/
            └── index.ts                 # Gemini function-calling AI Copilot backend

```

## Quick Setup (Run Once)

### 1. Run the SQL Schema in Supabase

1. Open your **Supabase Dashboard → SQL Editor → New Query**.

2. Paste the full contents of `supabase_setup.sql` and click **Run**.

3. This creates/updates:

   * `profiles` (with `is_leader`, `role`, `bio`, `avatar_url`, case-insensitive unique username)

   * `projects`, `project_members` (auto-accepted invites), `tasks`, `ai_messages`

   * Non-recursive RLS helper functions (`is_project_owner`, `is_project_member`)

   * RPC helpers (`is_username_available`, `search_users`)

   * Public `avatars` storage bucket with owner-only write policies

### 2. Create Demo Team Accounts (User A, User B, User C)

1. Copy `.env.example` to `.env` in your project root and fill in `SUPABASE_SERVICE_ROLE_KEY` (found in **Supabase Dashboard → Project Settings → API**).

2. Run:

   ```
   npm install
   npm run seed:demo
   
   ```

| Full Name | Username | Email | Password (Demo Only) | Role | 
| ----- | ----- | ----- | ----- | ----- | 
| User A | `user_a` | `usera@taskflow.demo` | `TaskFlow@UserA2026!` | Member | 
| User B | `user_b` | `userb@taskflow.demo` | `TaskFlow@UserB2026!` | Member | 
| User C | `user_c` | `userc@taskflow.demo` | `TaskFlow@UserC2026!` | Member | 

### 3. Deploy the AI Copilot Edge Function

1. Install / login to Supabase CLI (if not already):

   ```
   npx supabase login
   npx supabase link --project-ref eutshovijegpsrosedbp
   
   ```

2. Set your Gemini API key as a Supabase secret:

   ```
   npx supabase secrets set GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
   
   ```

3. Deploy the function:

   ```
   npx supabase functions deploy ai-copilot
   
   ```

### 4. Run Locally

Open `index.html` using VS Code **Live Server** (or `npx serve .`). Sign up as a **Project Leader (Yes)**, create a project, search/add **User A, B, and C**, and ask the AI Copilot to create & assign tasks!