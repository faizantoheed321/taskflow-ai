// Place in: scripts/seed_demo_users.mjs
// Run with: npm run seed:demo
// Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in your local .env file (never commit .env!)

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.\n" +
    "Copy .env.example to .env and fill in your Supabase Service Role key from:\n" +
    "Supabase Dashboard -> Project Settings -> API -> service_role"
  );
  process.exit(1);
}

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DEMO_USERS = [
  {
    full_name: "User A",
    username: "user_a",
    email: "usera@taskflow.demo",
    password: "TaskFlow@UserA2026!",
    is_leader: false,
    bio: "Demo Team Member A (Frontend & UI Tasks)",
  },
  {
    full_name: "User B",
    username: "user_b",
    email: "userb@taskflow.demo",
    password: "TaskFlow@UserB2026!",
    is_leader: false,
    bio: "Demo Team Member B (Backend & API Tasks)",
  },
  {
    full_name: "User C",
    username: "user_c",
    email: "userc@taskflow.demo",
    password: "TaskFlow@UserC2026!",
    is_leader: false,
    bio: "Demo Team Member C (QA & Testing Tasks)",
  },
];

async function findExistingUserByEmail(email) {
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 200 });
  if (error) throw error;
  return data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase()) || null;
}

async function seed() {
  console.log("Seeding TaskFlow AI demo team members (User A, B, C)...\n");

  for (const demo of DEMO_USERS) {
    let user = await findExistingUserByEmail(demo.email);

    if (!user) {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email: demo.email,
        password: demo.password,
        email_confirm: true,
        user_metadata: {
          username: demo.username,
          full_name: demo.full_name,
          is_leader: demo.is_leader,
        },
      });
      if (error) {
        console.error(`Failed to create ${demo.full_name}:`, error.message);
        continue;
      }
      user = data.user;
      console.log(`Created auth user: ${demo.full_name} (${demo.email})`);
    } else {
      // Ensure password & metadata stay in sync for testing
      const { error } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
        password: demo.password,
        email_confirm: true,
        user_metadata: {
          username: demo.username,
          full_name: demo.full_name,
          is_leader: demo.is_leader,
        },
      });
      if (error) {
        console.error(`Failed to update ${demo.full_name}:`, error.message);
        continue;
      }
      console.log(`Updated existing auth user: ${demo.full_name} (${demo.email})`);
    }

    // Ensure profiles row is cleanly synced
    const { error: profError } = await supabaseAdmin.from("profiles").upsert(
      {
        id: user.id,
        username: demo.username,
        full_name: demo.full_name,
        email: demo.email,
        bio: demo.bio,
        is_leader: demo.is_leader,
        role: demo.is_leader ? "leader" : "member",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    if (profError) {
      console.error(`Failed to upsert profile for ${demo.full_name}:`, profError.message);
    }
  }

  console.log("\nDemo accounts ready! (Test/demo use only)");
  console.table(
    DEMO_USERS.map((u) => ({
      Name: u.full_name,
      Username: u.username,
      Email: u.email,
      Password: u.password,
      Role: "Member",
    }))
  );
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
