"""
schemas.py - Pydantic request/response models
"""
from pydantic import BaseModel, EmailStr
from typing import Optional
from datetime import datetime


class RegisterRequest(BaseModel):
    username: str
    email: EmailStr
    password: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


class UserOut(BaseModel):
    id: int
    username: str
    email: str
    created_at: datetime

    class Config:
        from_attributes = True


class TicketRunRequest(BaseModel):
    ticket_ids: Optional[list[str]] = None  # None = run all tickets


class TicketResult(BaseModel):
    ticket_id: str
    status: str
    tool_calls: int
    iterations: int
    final_response: str


class AgentRunResponse(BaseModel):
    resolved: list[TicketResult]
    dead_letter: list[dict]
    total_tickets: int
    success_count: int
    fail_count: int
