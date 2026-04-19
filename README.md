#video recorded link 

link : https://drive.google.com/file/d/1pSWwKkth4dYXV5J_tyBQx-1N4Z6iWZQZ/view?usp=sharing


# ShopWave Agent — Full Stack

**Agentic AI Hackathon 2026 | React + FastAPI + Groq (Free)**

---

## Stack

| Layer | Tech |
|-------|------|
| Frontend | React 18 + Vite, React Router |
| Backend | FastAPI + Uvicorn |
| Auth | JWT (python-jose) + bcrypt |
| Database | SQLite (aiosqlite + SQLAlchemy async) |
| LLM | Firework API  |
| Agent | ReAct loop, 8 tools, fault injection |

---

## Quick Start

### 1. Backend

```bash
cd backend
pip install -r requirements.txt

# Create .env
cp .env.example .env
# Fill in GROQ_API_KEY from https://console.groq.com

uvicorn main:app --reload --port 8000
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
# Opens at http://localhost:5173
```

---

## Features

- **Register / Login** — JWT auth, bcrypt passwords, SQLite
- **Ticket Dashboard** — All 20 tickets, select any subset
- **Live Console** — SSE streaming, real-time per-ticket updates
- **Results View** — Final responses, tool call counts
- **Agent** — Full ReAct loop with firework api

---

## API Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | /auth/register | ✗ | Create account |
| POST | /auth/login | ✗ | Get JWT token |
| GET | /auth/me | ✓ | Current user |
| GET | /tickets | ✓ | List all tickets |
| GET | /tickets/{id} | ✓ | Single ticket |
| POST | /agent/run | ✓ | Run agent (SSE) |
| GET | /audit-log | ✓ | Agent audit log |

---

## .env (backend)

```
FIREWORK_API_KEY=gsk_xxxxxxxxxxxx
SECRET_KEY=your-random-secret
```
