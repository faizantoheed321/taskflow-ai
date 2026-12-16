import os
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List
from auth import verify_supabase_token
from database import supabase

app = FastAPI(title="TaskFlow AI Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Pydantic Models ---
class WorkspaceCreate(BaseModel):
    name: str

class BoardCreate(BaseModel):
    workspace_id: str
    title: str
    description: Optional[str] = None

class TaskCreate(BaseModel):
    board_id: str
    title: str
    description: Optional[str] = None
    status: Optional[str] = "To Do"
    priority: Optional[str] = "Medium"
    due_date: Optional[str] = None
    assignee_id: Optional[str] = None

class TaskUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[str] = None
    priority: Optional[str] = None
    due_date: Optional[str] = None
    assignee_id: Optional[str] = None

class TaskMove(BaseModel):
    status: str

class TaskAssign(BaseModel):
    assignee_id: Optional[str] = None

# --- Health & Auth Verify ---
@app.get("/")
def read_root():
    return {"status": "online", "project": "TaskFlow AI Backend"}

@app.get("/auth/verify")
def verify_user(user: dict = Depends(verify_supabase_token)):
    return {"message": "Token is valid", "user": user}

# --- Workspaces CRUD ---
@app.post("/workspaces", status_code=status.HTTP_201_CREATED)
def create_workspace(workspace: WorkspaceCreate, user: dict = Depends(verify_supabase_token)):
    user_id = user["user_id"]
    response = supabase.table("workspaces").insert({
        "name": workspace.name,
        "owner_id": user_id
    }).execute()
    return {"message": "Workspace created successfully", "data": response.data}

@app.get("/workspaces")
def get_workspaces(user: dict = Depends(verify_supabase_token)):
    user_id = user["user_id"]
    response = supabase.table("workspaces").select("*").eq("owner_id", user_id).execute()
    return {"workspaces": response.data}

@app.delete("/workspaces/{workspace_id}")
def delete_workspace(workspace_id: str, user: dict = Depends(verify_supabase_token)):
    ws = supabase.table("workspaces").select("id").eq("id", workspace_id).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized or workspace not found")
    supabase.table("workspaces").delete().eq("id", workspace_id).execute()
    return {"message": "Workspace deleted successfully"}

# --- Boards CRUD ---
@app.post("/boards", status_code=status.HTTP_201_CREATED)
def create_board(board: BoardCreate, user: dict = Depends(verify_supabase_token)):
    ws = supabase.table("workspaces").select("id").eq("id", board.workspace_id).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized or workspace not found")

    response = supabase.table("boards").insert({
        "workspace_id": board.workspace_id,
        "title": board.title,
        "description": board.description
    }).execute()
    return {"message": "Board created successfully", "data": response.data}

@app.get("/boards/{workspace_id}")
def get_boards(workspace_id: str, user: dict = Depends(verify_supabase_token)):
    ws = supabase.table("workspaces").select("id").eq("id", workspace_id).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized or workspace not found")

    response = supabase.table("boards").select("*").eq("workspace_id", workspace_id).execute()
    return {"boards": response.data}

@app.delete("/boards/{board_id}")
def delete_board(board_id: str, user: dict = Depends(verify_supabase_token)):
    board = supabase.table("boards").select("workspace_id").eq("id", board_id).execute()
    if not board.data:
        raise HTTPException(status_code=404, detail="Board not found")
    
    ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized access to board")

    supabase.table("boards").delete().eq("id", board_id).execute()
    return {"message": "Board deleted successfully"}

# --- Tasks CRUD & Advanced Actions ---
@app.post("/tasks", status_code=status.HTTP_201_CREATED)
def create_task(task: TaskCreate, user: dict = Depends(verify_supabase_token)):
    board = supabase.table("boards").select("workspace_id").eq("id", task.board_id).execute()
    if not board.data:
        raise HTTPException(status_code=404, detail="Board not found")
    
    ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized access to board")

    task_data = {k: v for k, v in task.dict().items() if v is not None}
    response = supabase.table("tasks").insert(task_data).execute()
    return {"message": "Task created successfully", "data": response.data}

@app.get("/tasks/{board_id}")
def get_tasks(board_id: str, user: dict = Depends(verify_supabase_token)):
    board = supabase.table("boards").select("workspace_id").eq("id", board_id).execute()
    if not board.data:
        raise HTTPException(status_code=404, detail="Board not found")
    
    ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized access to board")

    response = supabase.table("tasks").select("*").eq("board_id", board_id).execute()
    return {"tasks": response.data}

@app.patch("/tasks/{task_id}")
def update_task(task_id: str, task_update: TaskUpdate, user: dict = Depends(verify_supabase_token)):
    task = supabase.table("tasks").select("board_id").eq("id", task_id).execute()
    if not task.data:
        raise HTTPException(status_code=404, detail="Task not found")

    board = supabase.table("boards").select("workspace_id").eq("id", task.data[0]["board_id"]).execute()
    ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized access to task")

    update_data = {k: v for k, v in task_update.dict().items() if v is not None}
    if not update_data:
        raise HTTPException(status_code=400, detail="No fields to update")

    response = supabase.table("tasks").update(update_data).eq("id", task_id).execute()
    return {"message": "Task updated successfully", "data": response.data}

@app.patch("/tasks/{task_id}/move")
def move_task_status(task_id: str, move_data: TaskMove, user: dict = Depends(verify_supabase_token)):
    task = supabase.table("tasks").select("board_id").eq("id", task_id).execute()
    if not task.data:
        raise HTTPException(status_code=404, detail="Task not found")

    board = supabase.table("boards").select("workspace_id").eq("id", task.data[0]["board_id"]).execute()
    ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized access to task")

    response = supabase.table("tasks").update({"status": move_data.status}).eq("id", task_id).execute()
    return {"message": "Task status moved successfully", "data": response.data}

@app.patch("/tasks/{task_id}/assign")
def assign_task(task_id: str, assign_data: TaskAssign, user: dict = Depends(verify_supabase_token)):
    task = supabase.table("tasks").select("board_id").eq("id", task_id).execute()
    if not task.data:
        raise HTTPException(status_code=404, detail="Task not found")

    board = supabase.table("boards").select("workspace_id").eq("id", task.data[0]["board_id"]).execute()
    ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized access to task")

    response = supabase.table("tasks").update({"assignee_id": assign_data.assignee_id}).eq("id", task_id).execute()
    return {"message": "Task assignee updated successfully", "data": response.data}

@app.delete("/tasks/{task_id}")
def delete_task(task_id: str, user: dict = Depends(verify_supabase_token)):
    task = supabase.table("tasks").select("board_id").eq("id", task_id).execute()
    if not task.data:
        raise HTTPException(status_code=404, detail="Task not found")

    board = supabase.table("boards").select("workspace_id").eq("id", task.data[0]["board_id"]).execute()
    ws = supabase.table("workspaces").select("id").eq("id", board.data[0]["workspace_id"]).eq("owner_id", user["user_id"]).execute()
    if not ws.data:
        raise HTTPException(status_code=403, detail="Unauthorized access to task")

    supabase.table("tasks").delete().eq("id", task_id).execute()
    return {"message": "Task deleted successfully"}
