import os
from dotenv import load_dotenv
from google import genai
from google.genai import types
from database import supabase

load_dotenv()

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

# --- Typed Tool Functions with RLS & Ownership Verification ---

def get_board_tasks(board_id: str, user_id: str) -> dict:
    """Fetches all tasks for a specific board after verifying ownership."""
    try:
        board = supabase.table("boards").select("workspace_id").eq("id", board_id).execute()
        if not board.data:
            return {"error": "Board not found"}
        
        ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user_id).execute()
        if not ws.data:
            return {"error": "Unauthorized access to board"}
        
        tasks = supabase.table("tasks").select("*").eq("board_id", board_id).execute()
        return {"tasks": tasks.data}
    except Exception as e:
        return {"error": str(e)}

def get_overdue_tasks(workspace_id: str, user_id: str) -> dict:
    """Fetches overdue tasks across a workspace after verifying ownership."""
    try:
        ws = supabase.table("workspaces").select("id").eq("id", workspace_id).eq("owner_id", user_id).execute()
        if not ws.data:
            return {"error": "Unauthorized access to workspace"}
        
        boards = supabase.table("boards").select("id").eq("workspace_id", workspace_id).execute()
        board_ids = [b["id"] for b in boards.data]
        if not board_ids:
            return {"tasks": []}
        
        from datetime import datetime
        now = datetime.utcnow().isoformat()
        
        tasks = supabase.table("tasks").select("*").in_("board_id", board_ids).lt("due_date", now).neq("status", "Done").execute()
        return {"overdue_tasks": tasks.data}
    except Exception as e:
        return {"error": str(e)}

def create_task_tool(board_id: str, title: str, priority: str, user_id: str) -> dict:
    """Creates a new task on a board after verifying ownership."""
    try:
        board = supabase.table("boards").select("workspace_id").eq("id", board_id).execute()
        if not board.data:
            return {"error": "Board not found"}
        
        ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user_id).execute()
        if not ws.data:
            return {"error": "Unauthorized access to board"}
        
        res = supabase.table("tasks").insert({
            "board_id": board_id,
            "title": title,
            "priority": priority,
            "status": "To Do"
        }).execute()
        return {"message": "Task created successfully", "task": res.data}
    except Exception as e:
        return {"error": str(e)}

def update_task_status_tool(task_id: str, status_val: str, user_id: str) -> dict:
    """Updates a task's status after verifying ownership."""
    try:
        task = supabase.table("tasks").select("board_id").eq("id", task_id).execute()
        if not task.data:
            return {"error": "Task not found"}

        board = supabase.table("boards").select("workspace_id").eq("id", task.data[0]["board_id"]).execute()
        ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user_id).execute()
        if not ws.data:
            return {"error": "Unauthorized access to task"}

        res = supabase.table("tasks").update({"status": status_val}).eq("id", task_id).execute()
        return {"message": "Task status updated successfully", "task": res.data}
    except Exception as e:
        return {"error": str(e)}

# --- Agent Integration with Tools ---

def get_agent_response(prompt: str, context: dict) -> str:
    if not client:
        return "AI Agent not configured (Missing GEMINI_API_KEY)."
    
    user_id = context.get('user_id')
    workspace_id = context.get('workspace_id')
    board_id = context.get('board_id')
    
    system_instruction = f"""
    You are TaskFlow AI Copilot, an expert project management assistant built for Safura Solutions.
    You help users manage workspaces, project boards, and tasks.
    Current Context:
    - User ID: {user_id}
    - Workspace ID: {workspace_id}
    - Board ID: {board_id}
    
    You have access to tools to view tasks, check overdue work, create tasks, and update task statuses.
    Always use tools when the user asks to inspect or modify project data.
    """
    
    tools = [
        get_board_tasks,
        get_overdue_tasks,
        create_task_tool,
        update_task_status_tool
    ]
    
    try:
        response = client.models.generate_content(
            model='gemini-3.5-flash-lite',
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=0.7,
                tools=tools,
            ),
        )
        return response.text
    except Exception as e:
        return f"Error communicating with AI agent: {str(e)}"
