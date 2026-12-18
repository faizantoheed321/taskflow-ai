const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const SUPABASE_URL = process.env.SUPABASE_URL || "https://eutshovijegpsrosedbp.supabase.co";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

const DEMO_USERS = [
  { username: 'user_a', email: 'usera@taskflow.demo', password: 'Password123!', full_name: 'User A', is_leader: false, role: 'member' },
  { username: 'user_b', email: 'userb@taskflow.demo', password: 'Password123!', full_name: 'User B', is_leader: false, role: 'member' },
  { username: 'user_c', email: 'userc@taskflow.demo', password: 'Password123!', full_name: 'User C', is_leader: false, role: 'member' }
];

async function seed() {
  console.log("Seeding demo accounts (User A, User B, User C)...");
  for (const u of DEMO_USERS) {
    const { data: authData, error: authErr } = await supabaseAdmin.auth.admin.createUser({
      email: u.email,
      password: u.password,
      email_confirm: true,
      user_metadata: {
        username: u.username,
        full_name: u.full_name,
        is_leader: u.is_leader
      }
    });

    if (authErr) {
      if (authErr.message.includes("already registered")) {
        console.log(`User ${u.username} already exists. Skipping.`);
      } else {
        console.error(`Error creating ${u.username}:`, authErr.message);
      }
    } else {
      console.log(`Successfully created demo user: ${u.username} (${u.email})`);
    }
  }
  console.log("Seeding completed!");
}

seed();
