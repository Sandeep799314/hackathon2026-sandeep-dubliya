"""
tools/mock_tools.py — ShopWave Hackathon 2026
Realistic mock tools with fault injection: timeouts, malformed data, partial responses.
Data matches official hackathon sample data.
"""

import asyncio
import json
import random
import time
from datetime import datetime, timezone
from pathlib import Path

# ── Load data from JSON files ─────────────────────────────────────────────────
_DATA_DIR = Path(__file__).parent.parent / "data"

def _load(filename):
    with open(_DATA_DIR / filename) as f:
        return json.load(f)

def _get_orders():    return {o["order_id"]: o for o in _load("orders.json")}
def _get_customers(): return {c["email"]: c for c in _load("customers.json")}
def _get_products():  return {p["product_id"]: p for p in _load("products.json")}
def _get_kb():        return (_DATA_DIR / "knowledge-base.md").read_text()

# ── Fault injection config ────────────────────────────────────────────────────
FAULT_CONFIG = {
    "check_refund_eligibility": {"timeout_rate": 0.0, "malformed_rate": 0.0},
    "get_order":                {"timeout_rate": 0.0, "malformed_rate": 0.0},
    "get_customer":             {"timeout_rate": 0.0, "malformed_rate": 0.0},
    "issue_refund":             {"timeout_rate": 0.0, "malformed_rate": 0.0},
    "search_knowledge_base":    {"timeout_rate": 0.0, "malformed_rate": 0.0},
    "get_product":              {"timeout_rate": 0.0, "malformed_rate": 0.0},
    "send_reply":               {"timeout_rate": 0.0, "malformed_rate": 0.0},
    "escalate":                 {"timeout_rate": 0.0, "malformed_rate": 0.0},
}

async def _maybe_fault(tool_name: str):
    cfg = FAULT_CONFIG.get(tool_name, {})
    r = random.random()
    timeout_rate  = cfg.get("timeout_rate", 0.0)
    malformed_rate = cfg.get("malformed_rate", 0.0)
    if r < timeout_rate:
        await asyncio.sleep(10)
        raise TimeoutError(f"Tool '{tool_name}' timed out")
    elif r < timeout_rate + malformed_rate:
        raise ValueError(f"Tool '{tool_name}' returned malformed data")

# ── READ tools ────────────────────────────────────────────────────────────────

async def get_order(order_id: str) -> dict:
    await _maybe_fault("get_order")
    orders = _get_orders()
    order = orders.get(order_id)
    if not order:
        return {"error": "not_found", "order_id": order_id, "message": f"No order found: {order_id}"}
    return {"success": True, "order": order}

async def get_customer(email: str) -> dict:
    await _maybe_fault("get_customer")
    customers = _get_customers()
    customer = customers.get(email)
    if not customer:
        return {"error": "not_found", "email": email, "message": f"No customer found: {email}"}
    return {"success": True, "customer": customer}

async def get_product(product_id: str) -> dict:
    await _maybe_fault("get_product")
    products = _get_products()
    product = products.get(product_id)
    if not product:
        return {"error": "not_found", "product_id": product_id, "message": f"No product found: {product_id}"}
    return {"success": True, "product": product}

async def search_knowledge_base(query: str) -> dict:
    await _maybe_fault("search_knowledge_base")
    kb = _get_kb()
    query_words = query.lower().split()
    results = []
    for section in kb.split("\n## "):
        if not section.strip():
            continue
        if any(w in section.lower() for w in query_words):
            results.append(section.strip()[:800])
    if not results:
        return {"success": True, "results": [], "message": "No matching articles found."}
    return {"success": True, "results": results[:3]}

# ── WRITE tools ───────────────────────────────────────────────────────────────

async def check_refund_eligibility(order_id: str) -> dict:
    await _maybe_fault("check_refund_eligibility")
    orders = _get_orders()
    order = orders.get(order_id)
    if not order:
        return {"eligible": False, "reason": "Order not found"}

    status = order.get("status", "")
    refund_status = order.get("refund_status")

    # Already refunded
    if refund_status == "refunded":
        return {"eligible": False, "reason": "Refund already processed for this order", "refund_status": "already_refunded"}

    # Processing — can cancel/refund
    if status == "processing":
        return {"eligible": True, "reason": "Order in processing — can be cancelled and refunded", "amount": order.get("amount", 0)}

    # Delivered — check return window
    if status == "delivered":
        return_deadline = order.get("return_deadline")
        if return_deadline:
            deadline_dt = datetime.fromisoformat(return_deadline)
            now = datetime.now()
            if now.date() <= deadline_dt.date():
                return {"eligible": True, "reason": f"Within return window (deadline: {return_deadline})", "amount": order.get("amount", 0)}
            else:
                return {"eligible": False, "reason": f"Return window expired (deadline was {return_deadline})"}

    # Shipped — not eligible
    if status == "shipped":
        return {"eligible": False, "reason": "Order in transit — cannot refund until delivered"}

    return {"eligible": False, "reason": f"Order status '{status}' does not qualify for auto-refund"}

async def issue_refund(order_id: str, amount: float) -> dict:
    await _maybe_fault("issue_refund")
    orders = _get_orders()
    order = orders.get(order_id)
    if not order:
        return {"success": False, "error": "Order not found"}
    refund_id = f"RFD-{order_id}-{int(time.time())}"
    return {
        "success": True,
        "refund_id": refund_id,
        "order_id": order_id,
        "amount_refunded": amount,
        "message": f"Refund of ${amount:.2f} initiated for {order_id}. Credit within 5-7 business days.",
        "estimated_credit": "5-7 business days"
    }

async def send_reply(ticket_id: str, message: str) -> dict:
    await _maybe_fault("send_reply")
    return {
        "success": True,
        "ticket_id": ticket_id,
        "message_sent": True,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "preview": message[:120] + "..." if len(message) > 120 else message
    }

async def escalate(ticket_id: str, summary: str, priority: str) -> dict:
    await _maybe_fault("escalate")
    valid = {"low", "medium", "high", "urgent"}
    if priority not in valid:
        priority = "medium"
    esc_id = f"ESC-{ticket_id}-{int(time.time())}"
    queue = "senior_support" if priority in ("high", "urgent") else "support_queue"
    eta = "1 hour" if priority == "urgent" else "4 hours"
    return {
        "success": True,
        "escalation_id": esc_id,
        "ticket_id": ticket_id,
        "priority": priority,
        "assigned_queue": queue,
        "estimated_response": eta,
        "message": f"Escalated to {queue}. ETA: {eta}. ID: {esc_id}"
    }
