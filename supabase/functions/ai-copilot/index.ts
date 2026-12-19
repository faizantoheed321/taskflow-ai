// Place in: supabase/functions/ai-copilot/index.ts
// Deploy with: supabase functions deploy ai-copilot --no-verify-jwt=false
// Required secrets in Supabase Dashboard -> Edge Functions -> Secrets:
//   GEMINI_API_KEY   (required)
//   GEMINI_MODEL     (optional, defaults to "gemini-2.5-flash")
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are automatically injected by Supabase.

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") || "";
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

interface ChatRequest {
  prompt: string;
  project_id?: string | null;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const toolDeclarations = [
  {
    functionDeclarations: [
      {
        name: "create_project",
        description: "Create a new project (Leader only).",
        parameters: {
          type: "OBJECT",
          properties: {
            title: { type: "STRING", description: "Short clear title of the project." },
            description: { type: "STRING", description: "Project description and goals." },
          },
          required: ["title"],
        },
      },
      {
        name: "add_member_to_project",
        description: "Add/invite a registered user (e.g. user_a, user_b, user_c) to a project. Invites are auto-accepted (Leader only).",
        parameters: {
          type: "OBJECT",
          properties: {
            project_id: { type: "STRING", description: "Target project UUID. Defaults to active project if omitted." },
            username_or_email: { type: "STRING", description: "Username, full name, or email of the member to add." },
          },
          required: ["username_or_email"],
        },
      },
      {
        name: "create_task",
        description: "Create a task in a project and optionally assign it to a team member (Leader only).",
        parameters: {
          type: "OBJECT",
          properties: {
            project_id: { type: "STRING", description: "Target project UUID. Defaults to active project if omitted." },
            title: { type: "STRING", description: "Task title." },
            description: { type: "STRING", description: "Optional detailed instructions for the task." },
            assignee_username: { type: "STRING", description: "Optional username, full name, or email of the assignee (e.g. user_a, User B, userc@taskflow.demo)." },
            priority: { type: "STRING", enum: ["low", "medium", "high", "urgent"], description: "Task priority." },
            due_date: { type: "STRING", description: "Optional due date in YYYY-MM-DD format." },
          },
          required: ["title"],
        },
      },
      {
        name: "update_task_status",
        description: "Update a task status to todo, in_progress, or done (Leader or assigned Member).",
        parameters: {
          type: "OBJECT",
          properties: {
            task_id: { type: "STRING", description: "UUID of the task to update." },
            status: { type: "STRING", enum: ["todo", "in_progress", "done"] },
          },
          required: ["task_id", "status"],
        },
      },
      {
        name: "list_team_members",
        description: "List all registered TaskFlow AI users (including User A, User B, User C) so the leader can find and add them.",
        parameters: {
          type: "OBJECT",
          properties: {
            search_query: { type: "STRING", description: "Optional search filter by name, username, or email." },
          },
        },
      },
      {
        name: "get_project_summary",
        description: "Get live task counts (To Do, In Progress, Done), overdue tasks, and per-member workload for the active project.",
        parameters: {
          type: "OBJECT",
          properties: {
            project_id: { type: "STRING", description: "Project UUID. Defaults to active project if omitted." },
          },
        },
      },
    ],
  },
];

async function callGemini(contents: unknown[], systemInstruction: string) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      tools: toolDeclarations,
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      generationConfig: { temperature: 0.3 },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Gemini HTTP ${res.status}`;
    throw new Error(`Gemini API Error: ${msg}`);
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed. Use POST." }, 405);
  }

  try {
    // 1. Validate required environment secrets
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return jsonResponse({ error: "Server misconfiguration", details: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY." }, 500);
    }
    if (!GEMINI_API_KEY) {
      return jsonResponse({
        error: "GEMINI_API_KEY is not configured",
        details: "Add GEMINI_API_KEY in Supabase Dashboard -> Edge Functions -> Secrets, then redeploy ai-copilot.",
      }, 500);
    }

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false },
    });

    // 2. Verify caller JWT
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Missing or invalid Authorization header. Please sign in again." }, 401);
    }
    const token = authHeader.slice(7).trim();
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);
    if (authError || !user) {
      return jsonResponse({ error: "Unauthorized: Invalid session", details: authError?.message || "Please sign in again." }, 401);
    }

    // 3. Parse request body
    const body = (await req.json().catch(() => null)) as ChatRequest | null;
    const prompt = body?.prompt?.trim();
    const activeProjectId = body?.project_id || null;

    if (!prompt) {
      return jsonResponse({ error: "Please enter a message." }, 400);
    }

    // 4. Load caller profile
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("id, username, full_name, email, is_leader, role")
      .eq("id", user.id)
      .maybeSingle();

    const isLeader = Boolean(profile?.is_leader);

    // 5. Verify access & load active project context
    let projectContext = "No active project selected.";
    let activeProject: Record<string, unknown> | null = null;
    let projectMembers: Array<{ user_id: string; role: string; profiles: Record<string, unknown> | null }> = [];
    let projectTasks: Array<Record<string, unknown>> = [];

    if (activeProjectId) {
      const { data: proj } = await supabaseAdmin
        .from("projects")
        .select("*")
        .eq("id", activeProjectId)
        .maybeSingle();

      if (proj) {
        const { data: memCheck } = await supabaseAdmin
          .from("project_members")
          .select("id")
          .eq("project_id", activeProjectId)
          .eq("user_id", user.id)
          .maybeSingle();

        if (proj.owner_id !== user.id && !memCheck) {
          return jsonResponse({ error: "Forbidden: You do not have access to this project." }, 403);
        }

        activeProject = proj;
        const { data: mems } = await supabaseAdmin
          .from("project_members")
          .select("user_id, role, profiles(id, username, full_name, email)")
          .eq("project_id", activeProjectId);
        const { data: tasks } = await supabaseAdmin
          .from("tasks")
          .select("id, title, description, status, priority, due_date, assignee_id, profiles:assignee_id(username, full_name)")
          .eq("project_id", activeProjectId)
          .order("created_at", { ascending: false });

        projectMembers = (mems as typeof projectMembers) || [];
        projectTasks = tasks || [];
        projectContext = `Active Project ID: ${proj.id}
Title: ${proj.title}
Description: ${proj.description || "None"}
Are you the owner of this project?: ${proj.owner_id === user.id}
Joined Members: ${JSON.stringify(projectMembers)}
Tasks: ${JSON.stringify(projectTasks)}`;
      }
    }

    // 6. Save user message
    await supabaseAdmin.from("ai_messages").insert({
      user_id: user.id,
      project_id: activeProjectId,
      role: "user",
      content: prompt,
    });

    // Helper: find user profile by username, full_name, or email
    async function findUserProfile(query: string) {
      const clean = query.trim().toLowerCase();
      const { data: all } = await supabaseAdmin
        .from("profiles")
        .select("id, username, full_name, email, is_leader, role");
      if (!all || all.length === 0) return null;

      return (
        all.find((p) => (p.username || "").toLowerCase() === clean) ||
        all.find((p) => (p.email || "").toLowerCase() === clean) ||
        all.find((p) => (p.full_name || "").toLowerCase() === clean) ||
        all.find(
          (p) =>
            (p.username || "").toLowerCase().includes(clean) ||
            (p.full_name || "").toLowerCase().includes(clean) ||
            (p.email || "").toLowerCase().includes(clean)
        ) ||
        null
      );
    }

    // Tool execution handler
    const actionsTaken: Array<{ tool: string; result: unknown }> = [];

    async function executeTool(name: string, args: Record<string, unknown>) {
      if (name === "list_team_members") {
        const q = String(args.search_query || "").trim().toLowerCase();
        const { data: users } = await supabaseAdmin
          .from("profiles")
          .select("id, username, full_name, email, is_leader, role")
          .order("is_leader", { ascending: true })
          .order("username", { ascending: true });
        const filtered = (users || []).filter((u) => {
          if (!q) return true;
          return (
            (u.username || "").toLowerCase().includes(q) ||
            (u.full_name || "").toLowerCase().includes(q) ||
            (u.email || "").toLowerCase().includes(q)
          );
        });
        return { users: filtered };
      }

      if (name === "create_project") {
        if (!isLeader) return { error: "Only Project Leaders can create projects." };
        const title = String(args.title || "").trim();
        const description = String(args.description || "").trim();
        if (!title) return { error: "Project title is required." };

        const { data: proj, error } = await supabaseAdmin
          .from("projects")
          .insert({ title, description, owner_id: user.id, status: "active" })
          .select()
          .single();
        if (error) return { error: error.message };

        await supabaseAdmin.from("project_members").insert({
          project_id: proj.id,
          user_id: user.id,
          role: "leader",
          invite_status: "accepted",
        });

        return { success: true, project: proj };
      }

      if (name === "add_member_to_project") {
        const targetProjId = String(args.project_id || activeProjectId || "").trim();
        if (!targetProjId) return { error: "Please open or select a project first." };

        const { data: proj } = await supabaseAdmin.from("projects").select("owner_id, title").eq("id", targetProjId).maybeSingle();
        if (!proj || proj.owner_id !== user.id) {
          return { error: "Only the project owner/leader can add members." };
        }

        const targetUser = await findUserProfile(String(args.username_or_email || ""));
        if (!targetUser) {
          return { error: `Could not find user matching "${args.username_or_email}".` };
        }

        const { error } = await supabaseAdmin.from("project_members").upsert(
          {
            project_id: targetProjId,
            user_id: targetUser.id,
            role: "member",
            invite_status: "accepted",
          },
          { onConflict: "project_id,user_id" }
        );
        if (error) return { error: error.message };

        return { success: true, added: targetUser, project_title: proj.title };
      }

      if (name === "create_task") {
        const targetProjId = String(args.project_id || activeProjectId || "").trim();
        if (!targetProjId) return { error: "Please open or select a project first before creating tasks." };

        const { data: proj } = await supabaseAdmin.from("projects").select("owner_id").eq("id", targetProjId).maybeSingle();
        if (!proj || proj.owner_id !== user.id) {
          return { error: "Only the project owner/leader can create tasks in this project." };
        }

        let assigneeId: string | null = null;
        let assigneeName: string | null = null;
        if (args.assignee_username) {
          const matched = await findUserProfile(String(args.assignee_username));
          if (matched) {
            assigneeId = matched.id;
            assigneeName = matched.full_name || matched.username;
            // Ensure assignee is joined to the project (auto-accepted)
            await supabaseAdmin.from("project_members").upsert(
              {
                project_id: targetProjId,
                user_id: matched.id,
                role: "member",
                invite_status: "accepted",
              },
              { onConflict: "project_id,user_id" }
            );
          }
        }

        const priority = ["low", "medium", "high", "urgent"].includes(String(args.priority))
          ? String(args.priority)
          : "medium";

        const dueDate = args.due_date ? String(args.due_date) : null;

        const { data: task, error } = await supabaseAdmin
          .from("tasks")
          .insert({
            project_id: targetProjId,
            title: String(args.title || "Untitled Task").trim(),
            description: args.description ? String(args.description).trim() : null,
            assignee_id: assigneeId,
            created_by: user.id,
            status: "todo",
            priority,
            due_date: dueDate,
          })
          .select()
          .single();

        if (error) return { error: error.message };
        return { success: true, task, assigned_to: assigneeName || "Unassigned" };
      }

      if (name === "update_task_status") {
        const taskId = String(args.task_id || "").trim();
        const status = String(args.status || "").trim();
        if (!["todo", "in_progress", "done"].includes(status)) {
          return { error: "Invalid status. Use todo, in_progress, or done." };
        }

        const { data: task } = await supabaseAdmin
          .from("tasks")
          .select("id, project_id, assignee_id, title")
          .eq("id", taskId)
          .maybeSingle();
        if (!task) return { error: "Task not found." };

        const { data: proj } = await supabaseAdmin.from("projects").select("owner_id").eq("id", task.project_id).maybeSingle();
        const canUpdate = proj?.owner_id === user.id || task.assignee_id === user.id;
        if (!canUpdate) return { error: "You can only update tasks assigned to you or in projects you lead." };

        const { error } = await supabaseAdmin
          .from("tasks")
          .update({ status, updated_at: new Date().toISOString() })
          .eq("id", taskId);
        if (error) return { error: error.message };

        return { success: true, task_id: taskId, title: task.title, new_status: status };
      }

      if (name === "get_project_summary") {
        const targetProjId = String(args.project_id || activeProjectId || "").trim();
        if (!targetProjId) return { error: "No active project selected." };

        const { data: tasks } = await supabaseAdmin
          .from("tasks")
          .select("id, title, status, priority, due_date, profiles:assignee_id(username, full_name)")
          .eq("project_id", targetProjId);

        const list = tasks || [];
        const todo = list.filter((t) => t.status === "todo").length;
        const in_progress = list.filter((t) => t.status === "in_progress").length;
        const done = list.filter((t) => t.status === "done").length;
        const now = new Date();
        const overdue = list.filter((t) => t.status !== "done" && t.due_date && new Date(t.due_date) < now);

        return { total: list.length, todo, in_progress, done, overdue_count: overdue.length, overdue_tasks: overdue };
      }

      return { error: `Unknown tool: ${name}` };
    }

    const systemInstruction = `You are TaskFlow AI Copilot, a smart, action-taking project management assistant.
Current User: ${profile?.full_name || profile?.username || user.email} (@${profile?.username || "user"})
Is Project Leader: ${isLeader}
Today's Date: ${new Date().toISOString().slice(0, 10)}

${projectContext}

Rules:
- Use the provided tools whenever the user asks to create a project, add members, create/assign tasks, list team members, update task status, or summarize progress.
- If a leader asks to "plan and assign tasks to User A, B, and C" and no project is selected, politely ask them to open a project first (or offer to create one).
- If a member (not a leader) asks to create projects/tasks or add members, politely explain that only Project Leaders can do that.
- Keep responses concise, helpful, and clearly list any tasks created or changes made.`;

    const contents: Array<Record<string, unknown>> = [
      { role: "user", parts: [{ text: prompt }] },
    ];

    // Allow up to 3 tool-calling rounds (supports batch-creating tasks for User A, B, C!)
    let replyText = "";
    for (let round = 0; round < 3; round++) {
      const geminiData = await callGemini(contents, systemInstruction);
      const candidate = geminiData?.candidates?.[0];
      const parts = candidate?.content?.parts || [];

      const functionCalls = parts.filter((p: Record<string, unknown>) => p.functionCall);
      if (functionCalls.length === 0) {
        replyText = parts.map((p: { text?: string }) => p.text || "").join("").trim();
        break;
      }

      // Append model tool-call turn
      contents.push({ role: "model", parts });

      // Execute each tool call and send responses back
      const responseParts = [];
      for (const part of functionCalls) {
        const fc = part.functionCall as { name: string; args?: Record<string, unknown> };
        const result = await executeTool(fc.name, fc.args || {});
        actionsTaken.push({ tool: fc.name, result });
        responseParts.push({
          functionResponse: {
            name: fc.name,
            response: result,
          },
        });
      }

      contents.push({ role: "user", parts: responseParts });
    }

    if (!replyText) {
      replyText = actionsTaken.length > 0
        ? "Done! I executed the requested actions on your workspace."
        : "I couldn't generate a response. Please try rephrasing your request.";
    }

    // 7. Save assistant reply
    await supabaseAdmin.from("ai_messages").insert({
      user_id: user.id,
      project_id: activeProjectId,
      role: "assistant",
      content: replyText,
    });

    return jsonResponse({
      response: replyText,
      actions: actionsTaken,
      refresh_required: actionsTaken.length > 0,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("ai-copilot error:", message);
    return jsonResponse({ error: "AI Copilot Error", details: message }, 500);
  }
});
