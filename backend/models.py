from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class SessionStart(BaseModel):
    name: str
    age: int
    dilemma: str


class ChatMessage(BaseModel):
    future_self: str  # "30", "45", or "80"
    message: str


class SessionResponse(BaseModel):
    session_id: str


class MessageRecord(BaseModel):
    id: str
    session_id: str
    agent: str
    role: str
    content: str
    created_at: Optional[datetime] = None


class SessionRecord(BaseModel):
    id: str
    name: str
    age: int
    dilemma: str
    created_at: Optional[datetime] = None
    messages: Optional[List[MessageRecord]] = []
