import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") || "";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface ChatRequest {
  prompt: string;
  project_id?: string;
}

const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing Authorization header" }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const token = authHeader.replace('Bearer ', '');
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token);

    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized: Invalid JWT", details: authError?.message }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const { prompt, project_id } = (await req.json()) as ChatRequest;
    if (!prompt) {
      return new Response(JSON.stringify({ error: "Missing prompt" }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    // Fetch user profile & role
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single();

    const isLeader = profile?.is_leader || false;

    // Fetch project tasks and members for context
    let projectContext = "";
    let projectMembers: any[] = [];
    let projectTasks: any[] = [];

    if (project_id) {
      const { data: proj } = await supabaseAdmin.from('projects').select('*').eq('id', project_id).single();
      const { data: mems } = await supabaseAdmin.from('project_members').select('user_id, profiles(username, full_name)').eq('project_id', project_id);
      const { data: tasks } = await supabaseAdmin.from('tasks').select('id, title, status, priority, due_date, assignee_id, profiles:assignee_id(username)').eq('project_id', project_id);

      projectMembers = mems || [];
      projectTasks = tasks || [];
      projectContext = `Project: ${proj?.title}\nDescription: ${proj?.description}\nMembers: ${JSON.stringify(projectMembers)}\nTasks: ${JSON.stringify(projectTasks)}`;
    } else {
      const { data: tasks } = await supabaseAdmin.from('tasks').select('*').eq('created_by', user.id);
      projectContext = `User Tasks: ${JSON.stringify(tasks || [])}`;
    }

    // Save user message to ai_messages
    await supabaseAdmin.from('ai_messages').insert({
      user_id: user.id,
      project_id: project_id || null,
      role: 'user',
      content: prompt
    });

    // Call Gemini 2.5 Flash / 3.5 Flash via Google Generative Language REST API
    const geminiRes = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are TaskFlow AI Copilot, an expert project management assistant built for Safura Solutions.
User Name: ${profile?.full_name || profile?.username}
Is Project Leader: ${isLeader}
Current Project Context:
${projectContext}

User Prompt: ${prompt}

Provide a concise, intelligent response. If the user asks to create tasks or inspect progress, provide actionable insights.`
              }
            ]
          }
        ]
      })
    });

    const geminiData = await geminiRes.json();
    const replyText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text || "I've processed your request successfully.";

    // Save assistant reply
    await supabaseAdmin.from('ai_messages').insert({
      user_id: user.id,
      project_id: project_id || null,
      role: 'assistant',
      content: replyText
    });

    return new Response(JSON.stringify({ response: replyText, tasks: projectTasks }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (err: any) {
    return new Response(JSON.stringify({ error: "Internal Server Error", details: err.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});
