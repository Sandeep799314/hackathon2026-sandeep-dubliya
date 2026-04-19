"""
main.py - FastAPI — Fireworks AI (Llama 3.3 70B)
ShopWave Hackathon 2026
"""
import json
import os
from pathlib import Path
from fastapi import FastAPI, Depends, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from dotenv import load_dotenv
import asyncio
from openai import AsyncOpenAI

load_dotenv()

from database import get_db, init_db
from models import User
from auth import hash_password, verify_password, create_access_token, decode_token
from schemas import RegisterRequest, LoginRequest, TokenResponse, UserOut, TicketRunRequest
from agent.core import resolve_ticket, CONCURRENCY_LIMIT

app = FastAPI(title="ShopWave Agent — Fireworks AI")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

bearer_scheme = HTTPBearer()

@app.on_event("startup")
async def startup():
    await init_db()

async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db)
) -> User:
    payload = decode_token(credentials.credentials)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    result = await db.execute(select(User).where(User.id == int(payload.get("sub", 0))))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user

@app.post("/auth/register", response_model=TokenResponse)
async def register(data: RegisterRequest, db: AsyncSession = Depends(get_db)):
    r1 = await db.execute(select(User).where(User.email == data.email))
    if r1.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Email already registered")
    r2 = await db.execute(select(User).where(User.username == data.username))
    if r2.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Username already taken")
    user = User(username=data.username, email=data.email, hashed_password=hash_password(data.password))
    db.add(user)
    await db.commit()
    await db.refresh(user)
    token = create_access_token({"sub": str(user.id)})
    return TokenResponse(access_token=token, username=user.username)

@app.post("/auth/login", response_model=TokenResponse)
async def login(data: LoginRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == data.email))
    user = result.scalar_one_or_none()
    if not user or not verify_password(data.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = create_access_token({"sub": str(user.id)})
    return TokenResponse(access_token=token, username=user.username)

@app.get("/auth/me", response_model=UserOut)
async def me(current_user: User = Depends(get_current_user)):
    return current_user

@app.get("/tickets")
async def get_tickets(current_user: User = Depends(get_current_user)):
    with open(Path(__file__).parent / "data" / "tickets.json") as f:
        return json.load(f)

@app.get("/tickets/{ticket_id}")
async def get_ticket(ticket_id: str, current_user: User = Depends(get_current_user)):
    with open(Path(__file__).parent / "data" / "tickets.json") as f:
        tickets = json.load(f)
    t = next((x for x in tickets if x["ticket_id"] == ticket_id), None)
    if not t:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return t

@app.get("/customers")
async def get_customers(current_user: User = Depends(get_current_user)):
    with open(Path(__file__).parent / "data" / "customers.json") as f:
        return json.load(f)

@app.get("/orders")
async def get_orders(current_user: User = Depends(get_current_user)):
    with open(Path(__file__).parent / "data" / "orders.json") as f:
        return json.load(f)

@app.post("/agent/run")
async def run_agent_endpoint(body: TicketRunRequest, current_user: User = Depends(get_current_user)):
    api_key = os.getenv("FIREWORKS_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="FIREWORKS_API_KEY not set in .env")

    with open(Path(__file__).parent / "data" / "tickets.json") as f:
        all_tickets = json.load(f)

    tickets = [t for t in all_tickets if t["ticket_id"] in body.ticket_ids] if body.ticket_ids else all_tickets

    async def event_stream():
        client = AsyncOpenAI(api_key=api_key, base_url="https://api.fireworks.ai/inference/v1")
        semaphore = asyncio.Semaphore(CONCURRENCY_LIMIT)
        audit_log = []
        results = []
        dead_letter = []

        yield f"data: {json.dumps({'type': 'start', 'total': len(tickets), 'concurrency': CONCURRENCY_LIMIT})}\n\n"

        async def process_one(ticket):
            try:
                result = await resolve_ticket(client, ticket, audit_log, semaphore)
                results.append(result)
                # Extract tool names used for this ticket from audit_log
                tools_used = [
                    e["tool"] for e in audit_log
                    if e.get("event") == "tool_call" and e.get("ticket_id") == ticket["ticket_id"]
                ]
                result["tools_used"] = tools_used
                return {"type": "ticket_done", "result": result}
            except Exception as e:
                err = {"ticket_id": ticket["ticket_id"], "error": str(e)}
                dead_letter.append(err)
                return {"type": "ticket_error", "result": err}

        for coro in asyncio.as_completed([process_one(t) for t in tickets]):
            event = await coro
            yield f"data: {json.dumps(event)}\n\n"

        logs_dir = Path(__file__).parent / "logs"
        logs_dir.mkdir(exist_ok=True)
        with open(logs_dir / "audit_log.json", "w") as f:
            json.dump(audit_log, f, indent=2)

        yield f"data: {json.dumps({'type': 'complete', 'total': len(tickets), 'success': len(results), 'failed': len(dead_letter)})}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")

@app.get("/audit-log")
async def get_audit_log(current_user: User = Depends(get_current_user)):
    log_path = Path(__file__).parent / "logs" / "audit_log.json"
    if not log_path.exists():
        return []
    with open(log_path) as f:
        return json.load(f)

@app.get("/health")
async def health():
    return {"status": "ok", "model": "llama-v3p3-70b-instruct", "provider": "Fireworks AI", "concurrency": CONCURRENCY_LIMIT}
