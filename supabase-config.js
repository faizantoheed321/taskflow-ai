// supabase-config.js
// Shared Supabase client configuration for TaskFlow AI

const SUPABASE_URL = "https://eutshovijegpsrosedbp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2E0BYjBbKFSroW_ur89LfQ_FUwIId9d";

let supabaseClient = null;

try {
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  }
} catch (err) {
  console.error("Failed to initialize Supabase client:", err);
}

window.supabaseClient = supabaseClient;
