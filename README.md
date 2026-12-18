# TaskFlow AI — Full-Stack Project & Task Management App

A project management web application paired with an action-capable AI Side-Chat Copilot, built by Faizan Toheed.

## Tech Stack
- **Frontend:** HTML5, Tailwind CSS, JavaScript (Vanilla ES6)
- **Backend & AI:** Supabase (PostgreSQL, Authentication, RLS Policies, Storage) + Google Gemini AI (via Edge Functions / Serverless API)

---

## Getting Started & Deployment Guide

### 1. Supabase Backend Setup
1. Create a project on [Supabase](https://supabase.com/).
2. Go to the **SQL Editor** and execute the entire script found in `supabase_setup.sql`. This will:
   - Create `public.profiles`, `public.tasks`, and `public.ai_messages` tables with Row-Level Security (RLS) enabled.
   - Create the `is_username_available` RPC helper function.
   - Set up automatic profile triggers on user sign up.
   - Create and secure the public `avatars` Storage bucket.

### 2. Configure Environment & Supabase Credentials
1. Open `supabase-config.js` and verify your `SUPABASE_URL` and `SUPABASE_ANON_KEY`.
2. Create a `.env` file in your root folder (or set Supabase / Deno Secrets) containing:
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_ANON_KEY=your-anon-key
   GEMINI_API_KEY=your-gemini-api-key
   ```

### 3. Running Locally
Simply open `index.html` or `signup.html` in your browser (or use a live server extension like VS Code Live Server).
