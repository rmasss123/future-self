import os
from supabase import create_client, Client
from dotenv import load_dotenv

load_dotenv()

_client: Client = None


def get_client() -> Client:
    global _client
    if _client is None:
        url = os.getenv("SUPABASE_URL")
        key = os.getenv("SUPABASE_KEY")
        if not url or not key:
            raise ValueError("SUPABASE_URL and SUPABASE_KEY must be set in .env")
        _client = create_client(url, key)
    return _client


async def create_session(name: str, age: int, dilemma: str) -> str:
    client = get_client()
    response = client.table("sessions").insert({
        "name": name,
        "age": age,
        "dilemma": dilemma,
    }).execute()
    return response.data[0]["id"]


async def save_message(session_id: str, agent: str, role: str, content: str):
    client = get_client()
    client.table("messages").insert({
        "session_id": session_id,
        "agent": agent,
        "role": role,
        "content": content,
    }).execute()


async def get_session(session_id: str) -> dict:
    client = get_client()
    response = client.table("sessions").select("*").eq("id", session_id).execute()
    if not response.data:
        return None
    return response.data[0]


async def get_messages(session_id: str) -> list:
    client = get_client()
    response = (
        client.table("messages")
        .select("*")
        .eq("session_id", session_id)
        .order("created_at")
        .execute()
    )
    return response.data
