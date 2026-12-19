// supabase-config.js
// Place in: project root (same folder as index.html)

const SUPABASE_URL = "https://eutshovijegpsrosedbp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_2E0BYjBbKFSroW_ur89LfQ_FUwIId9d";
const SUPABASE_EDGE_AI_URL = `${SUPABASE_URL}/functions/v1/ai-copilot`;

let supabaseClient = null;

try {
  if (window.supabase && typeof window.supabase.createClient === "function") {
    supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  } else {
    console.error("Supabase JS library not loaded before supabase-config.js.");
  }
} catch (err) {
  console.error("Failed to initialize Supabase client:", err);
}

window.SUPABASE_URL = SUPABASE_URL;
window.SUPABASE_ANON_KEY = SUPABASE_ANON_KEY;
window.SUPABASE_EDGE_AI_URL = SUPABASE_EDGE_AI_URL;
window.supabaseClient = supabaseClient;
