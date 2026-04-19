"""
agent/core.py — ShopWave Hackathon 2026
ReAct loop using Fireworks AI — Llama 3.3 70B (OpenAI-compatible)
Concurrency: 3 tickets simultaneously
"""

import asyncio
import json
import os
import logging
from datetime import datetime, timezone
from pathlib import Path

from openai import AsyncOpenAI

from tools.mock_tools import (
    get_order, get_customer, get_product,
    search_knowledge_base, check_refund_eligibility,
    issue_refund, send_reply, escalate
)

# ── Config ────────────────────────────────────────────────────────────────────
MODEL             = "accounts/fireworks/models/llama-v3p3-70b-instruct"
MAX_ITERATIONS    = 12
TOOL_TIMEOUT      = 8
RETRY_BUDGET      = 2
CONCURRENCY_LIMIT = 3

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger(__name__)

# ── Tool schemas ──────────────────────────────────────────────────────────────
TOOLS = [
    {"type":"function","function":{"name":"get_order","description":"Get full order details by order ID — status, amount, delivery date, return deadline, refund status.","parameters":{"type":"object","properties":{"order_id":{"type":"string","description":"e.g. ORD-1001"}},"required":["order_id"]}}},
    {"type":"function","function":{"name":"get_customer","description":"Get customer profile by email — name, tier (standard/premium/vip), history, notes.","parameters":{"type":"object","properties":{"email":{"type":"string"}},"required":["email"]}}},
    {"type":"function","function":{"name":"get_product","description":"Get product metadata — category, warranty months, return window days, returnable flag.","parameters":{"type":"object","properties":{"product_id":{"type":"string","description":"e.g. P001"}},"required":["product_id"]}}},
    {"type":"function","function":{"name":"search_knowledge_base","description":"Search ShopWave policies and FAQs — return policy, refund policy, warranty, escalation rules, tier privileges.","parameters":{"type":"object","properties":{"query":{"type":"string"}},"required":["query"]}}},
    {"type":"function","function":{"name":"check_refund_eligibility","description":"Check if order is eligible for refund. MUST call before issue_refund. May timeout or fail — handle gracefully.","parameters":{"type":"object","properties":{"order_id":{"type":"string"}},"required":["order_id"]}}},
    {"type":"function","function":{"name":"issue_refund","description":"Issue refund. IRREVERSIBLE — only after check_refund_eligibility returns eligible=true.","parameters":{"type":"object","properties":{"order_id":{"type":"string"},"amount":{"type":"number","description":"Amount in USD"}},"required":["order_id","amount"]}}},
    {"type":"function","function":{"name":"send_reply","description":"Send reply to customer. Always call this at the end to close the ticket.","parameters":{"type":"object","properties":{"ticket_id":{"type":"string"},"message":{"type":"string","description":"Professional, empathetic reply to customer"}},"required":["ticket_id","message"]}}},
    {"type":"function","function":{"name":"escalate","description":"Escalate to human agent — use for warranty claims, replacement requests, fraud, refund>$200, confidence<0.6.","parameters":{"type":"object","properties":{"ticket_id":{"type":"string"},"summary":{"type":"string","description":"Issue summary + what was attempted + recommended resolution"},"priority":{"type":"string","enum":["low","medium","high","urgent"]}},"required":["ticket_id","summary","priority"]}}}
]

SYSTEM_PROMPT = """You are an autonomous customer support agent for ShopWave e-commerce.
You MUST use tools to resolve every ticket. Never answer from memory alone.

## STEP-BY-STEP TOOL CHAIN (mandatory every ticket):

STEP 1 — call get_customer with the customer email from the ticket
STEP 2 — call get_order with the order ID from the ticket (if no order ID, skip)
STEP 3 — call search_knowledge_base with the issue type (e.g. "refund policy", "return window", "warranty")
STEP 4 — Based on results, take action:
  - Refund request → call check_refund_eligibility first, then issue_refund if eligible=true
  - Order cancellation → verify status is "processing", then confirm cancellation via send_reply
  - Warranty issue → call escalate (warranty team handles these)
  - Replacement request → call escalate
  - General question → call send_reply with policy info from knowledge base
STEP 5 — ALWAYS call send_reply at the end to close the ticket

## ESCALATION (call escalate tool):
- Warranty claims
- Replacement requests (customer wants replacement not refund)
- Refund amount > $200
- Fraud or social engineering suspected
- Customer email not found in system
- Confidence in resolution < 0.6

## CUSTOMER TIERS:
- standard: Standard policy only, no exceptions
- premium: Can approve borderline cases (1-3 days outside return window), add supervisor note
- vip: Maximum leniency, always check customer notes field for pre-approvals

## IMPORTANT RULES:
- NEVER call issue_refund without calling check_refund_eligibility first
- issue_refund is IRREVERSIBLE — only call when eligible=true
- If order ID is missing, use get_customer to look up orders by email
- If customer email not in system, ask for more info via send_reply

## AFTER ALL TOOL CALLS output this JSON:
{
  "resolution": "<what was done>",
  "confidence": <0.0-1.0>,
  "actions_taken": ["list", "of", "actions"],
  "reasoning": "<brief explanation>"
}
"""

# ── Tool registry ─────────────────────────────────────────────────────────────
TOOL_REGISTRY = {
    "get_order": get_order,
    "get_customer": get_customer,
    "get_product": get_product,
    "search_knowledge_base": search_knowledge_base,
    "check_refund_eligibility": check_refund_eligibility,
    "issue_refund": issue_refund,
    "send_reply": send_reply,
    "escalate": escalate,
}

async def _run_tool(tool_name: str, tool_input: dict, audit_log: list, ticket_id: str) -> str:
    func = TOOL_REGISTRY.get(tool_name)
    if not func:
        return json.dumps({"error": f"Unknown tool: {tool_name}"})

    last_error = None
    for attempt in range(RETRY_BUDGET + 1):
        try:
            result = await asyncio.wait_for(func(**tool_input), timeout=TOOL_TIMEOUT)
            audit_log.append({
                "event": "tool_result", "ticket_id": ticket_id,
                "tool": tool_name, "input": tool_input,
                "result": result, "attempt": attempt + 1,
                "timestamp": datetime.now(timezone.utc).isoformat()
            })
            return json.dumps(result)
        except (TimeoutError, asyncio.TimeoutError) as e:
            last_error = e
            logger.warning(f"[{ticket_id}] Tool '{tool_name}' timeout (attempt {attempt+1})")
            audit_log.append({"event": "tool_timeout", "ticket_id": ticket_id, "tool": tool_name, "attempt": attempt+1, "timestamp": datetime.now(timezone.utc).isoformat()})
            if attempt < RETRY_BUDGET:
                await asyncio.sleep(2 ** attempt)
        except ValueError as e:
            last_error = e
            logger.warning(f"[{ticket_id}] Tool '{tool_name}' malformed data (attempt {attempt+1}): {e}")
            audit_log.append({"event": "tool_malformed", "ticket_id": ticket_id, "tool": tool_name, "error": str(e), "attempt": attempt+1, "timestamp": datetime.now(timezone.utc).isoformat()})
            if attempt < RETRY_BUDGET:
                await asyncio.sleep(2 ** attempt)
        except Exception as e:
            logger.error(f"[{ticket_id}] Tool '{tool_name}' unexpected error: {e}")
            audit_log.append({"event": "tool_error", "ticket_id": ticket_id, "tool": tool_name, "error": str(e), "timestamp": datetime.now(timezone.utc).isoformat()})
            return json.dumps({"error": str(e), "tool": tool_name})

    return json.dumps({"error": f"Tool '{tool_name}' failed after {RETRY_BUDGET+1} attempts: {str(last_error)}", "recoverable": True})

async def resolve_ticket(client: AsyncOpenAI, ticket: dict, audit_log: list, semaphore: asyncio.Semaphore) -> dict:
    async with semaphore:
        ticket_id = ticket["ticket_id"]
        logger.info(f"[{ticket_id}] Starting resolution...")

        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": (
                f"Ticket ID: {ticket['ticket_id']}\n"
                f"Customer Email: {ticket['customer_email']}\n"
                f"Subject: {ticket['subject']}\n"
                f"Body: {ticket['body']}\n"
                f"Created At: {ticket.get('created_at', 'N/A')}"
            )}
        ]

        iteration = 0
        tool_call_count = 0
        final_text = ""
        customer_reply = ""   # actual message sent to customer via send_reply tool
        escalation_summary = ""  # summary if ticket was escalated

        try:
            while iteration < MAX_ITERATIONS:
                iteration += 1
                logger.info(f"[{ticket_id}] Iteration {iteration}")

                # First iteration: FORCE tool use so model doesn't skip to text
                # After tools called at least once, let model decide when to stop
                forced = (iteration == 1 and tool_call_count == 0)
                response = await client.chat.completions.create(
                    model=MODEL,
                    max_tokens=4096,
                    tools=TOOLS,
                    tool_choice="required" if forced else "auto",
                    messages=messages
                )

                choice = response.choices[0]
                message = choice.message

                # --- FIX: Handle models that return tool calls in content string ---
                # Use regex to find JSON even if surrounded by text or tags
                content_text = message.content or ""
                current_tool_calls = message.tool_calls or []

                if not current_tool_calls:
                    import re
                    # Look for anything that looks like a JSON object {...}
                    # We use a non-greedy match to find individual JSON objects
                    json_matches = re.findall(r'\{[^{}]*\}', content_text.replace("\n", " "))
                    # Also try a broader match if no small matches found
                    if not json_matches:
                        json_matches = re.findall(r'\{.*\}', content_text.replace("\n", " "), re.DOTALL)

                    for potential_json in json_matches:
                        try:
                            clean_json = potential_json
                            for tag in ["<|python_tag|>", "<|/python_tag|>", "```json", "```"]:
                                clean_json = clean_json.replace(tag, "")
                            
                            tc_data = json.loads(clean_json.strip())
                            target = tc_data.get("function") if tc_data.get("type") == "function" else tc_data
                            
                            if isinstance(target, dict) and "name" in target:
                                from openai.types.chat.chat_completion_message_tool_call import ChatCompletionMessageToolCall, Function
                                import uuid
                                fake_id = f"call_{uuid.uuid4().hex}"
                                
                                args = target.get("parameters") or target.get("arguments") or {}
                                args_str = json.dumps(args) if isinstance(args, dict) else str(args)
                                    
                                current_tool_calls = [ChatCompletionMessageToolCall(
                                    id=fake_id, type="function",
                                    function=Function(name=target["name"], arguments=args_str)
                                )]
                                logger.info(f"[{ticket_id}] Extracted tool call from content: {target['name']}")
                                break
                        except:
                            continue

                assistant_msg = {"role": "assistant", "content": content_text}
                if current_tool_calls:
                    assistant_msg["tool_calls"] = [
                        {"id": tc.id, "type": "function", "function": {"name": tc.function.name, "arguments": tc.function.arguments}}
                        for tc in current_tool_calls
                    ]
                messages.append(assistant_msg)

                if not current_tool_calls:
                    final_text = content_text
                    logger.info(f"[{ticket_id}] No more tool calls. Final text length: {len(final_text)}")
                    break

                for tc in current_tool_calls:
                    tool_name = tc.function.name
                    try:
                        tool_input = json.loads(tc.function.arguments)
                    except json.JSONDecodeError:
                        tool_input = {}

                    tool_call_count += 1
                    audit_log.append({
                        "event": "tool_call", "ticket_id": ticket_id,
                        "tool": tool_name, "input": tool_input,
                        "tool_use_id": tc.id, "iteration": iteration,
                        "timestamp": datetime.now(timezone.utc).isoformat()
                    })
                    logger.info(f"[{ticket_id}] Executing Tool: {tool_name}")

                    # Capture the actual customer reply message
                    if tool_name == "send_reply":
                        msg = tool_input.get("message") or tool_input.get("text") or ""
                        if msg:
                            customer_reply = msg
                            logger.info(f"[{ticket_id}] Captured customer_reply from tool call")
                    
                    # Capture escalation summary
                    if tool_name == "escalate":
                        esc = tool_input.get("summary") or tool_input.get("reason") or ""
                        if esc:
                            escalation_summary = esc
                            logger.info(f"[{ticket_id}] Captured escalation_summary from tool call")

                    result_str = await _run_tool(tool_name, tool_input, audit_log, ticket_id)
                    messages.append({"role": "tool", "tool_call_id": tc.id, "content": result_str})

            audit_log.append({
                "event": "ticket_resolved", "ticket_id": ticket_id,
                "tool_calls_made": tool_call_count, "iterations": iteration,
                "timestamp": datetime.now(timezone.utc).isoformat()
            })

            # --- ROBUST FALLBACK ---
            if not customer_reply and not escalation_summary:
                logger.info(f"[{ticket_id}] No reply captured from tools, attempting fallback from final_text")
                
                # If final_text contains a tool call JSON, it's NOT a reply
                is_tool_call = '"name":' in final_text and ('"parameters":' in final_text or '"arguments":' in final_text)
                
                if final_text and not is_tool_call:
                    # Try to extract resolution from a JSON blob if present
                    try:
                        import re
                        match = re.search(r'\{.*\}', final_text.replace("\n", " "), re.DOTALL)
                        if match:
                            data = json.loads(match.group())
                            customer_reply = data.get("resolution") or data.get("message") or data.get("reply") or ""
                    except:
                        pass
                    
                    # If extraction failed or it wasn't JSON, use the cleaned text
                    if not customer_reply:
                        clean_reply = final_text
                        for tag in ["<|python_tag|>", "<|/python_tag|>", "```json", "```"]:
                            clean_reply = clean_reply.replace(tag, "")
                        customer_reply = clean_reply.strip()
                
            # Final sanity check: if it still looks like JSON or tool call, clear it
            if customer_reply and ('{"name":' in customer_reply or '"type": "function"' in customer_reply):
                customer_reply = ""

            # Absolute last resort
            if not customer_reply and not escalation_summary:
                customer_reply = "The ticket has been processed and resolved. Please check the logs for details."

            return {
                "ticket_id": ticket_id,
                "status": "resolved",
                "tool_calls": tool_call_count,
                "iterations": iteration,
                "final_response": final_text,
                "customer_reply": customer_reply,
                "escalation_summary": escalation_summary,
                "was_escalated": bool(escalation_summary),
            }

        except Exception as e:
            logger.error(f"[{ticket_id}] Fatal: {e}")
            audit_log.append({"event": "ticket_failed", "ticket_id": ticket_id, "error": str(e), "timestamp": datetime.now(timezone.utc).isoformat()})
            raise
