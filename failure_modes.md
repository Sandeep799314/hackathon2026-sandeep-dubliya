# ShopWave Agent — Failure Mode Analysis

## Overview

The ShopWave autonomous support agent is designed to handle real-world failure conditions gracefully. Below are documented failure scenarios, their triggers, and how the system responds.

---

## Failure Mode 1: Tool Timeout (check_refund_eligibility)

**Scenario:** The `check_refund_eligibility` tool has a 15% timeout rate (simulated). During concurrent processing of multiple tickets, this tool may hang for 6+ seconds before raising a `TimeoutError`.

**Trigger:** Random fault injection in `mock_tools.py` → `asyncio.sleep(6)` followed by `raise TimeoutError`.

**System Response:**
- The agent wraps all tool calls in `asyncio.wait_for(..., timeout=10)` inside `resolve_ticket`.
- If the tool times out, it catches the exception and returns `{"error": "Tool timed out"}` as the tool result.
- The agent logs the failure to the audit log with event type `tool_result` and the error payload.
- The agent then proceeds to escalate the ticket with a structured summary rather than crashing or silently dropping it.
- The ticket is moved to a dead-letter style log entry so it is never lost.

**Example Log Entry:**
```json
{
  "event": "tool_result",
  "ticket_id": "TKT-001",
  "tool": "check_refund_eligibility",
  "result": {"error": "Tool timed out after 10s"},
  "timestamp": "2024-03-15T09:12:05Z"
}
```

---

## Failure Mode 2: Malformed Tool Response (get_order / search_knowledge_base)

**Scenario:** Tools such as `get_order` (5% rate) and `search_knowledge_base` (5% rate) randomly raise a `ValueError` simulating malformed/unparseable data — e.g., corrupted JSON, missing required fields, or partial responses from a real downstream API.

**Trigger:** `raise ValueError(f"Tool '{tool_name}' returned malformed/unparseable data")`

**System Response:**
- The agent catches the `ValueError` inside the tool execution block.
- Returns a structured error dict: `{"error": "malformed response from tool"}`.
- The agent does NOT proceed with actions that depend on the missing data (e.g., will not issue a refund if order data is corrupt).
- Instead, it escalates the ticket with priority `high` and includes in the escalation summary: what data was missing, what was attempted, and what the customer originally requested.
- All errors are written to the audit log for human review.

**Example Escalation Summary:**
```
Ticket TKT-003: Unable to retrieve order data due to malformed tool response. 
Customer requested warranty claim for BrewMaster coffee maker. 
Escalating to human agent for manual data lookup and resolution.
```

---

## Failure Mode 3: Customer Not Found / Unknown Email

**Scenario:** A ticket arrives from an email address not registered in the system (e.g., TKT-016: `unknown.user@email.com`). The `get_customer` tool returns `{"error": "not_found"}`.

**Trigger:** Email lookup returns no match in the CUSTOMERS database.

**System Response:**
- The agent detects the `error: not_found` response from `get_customer`.
- It does NOT attempt to look up orders or issue any action without verified customer identity.
- It sends a polite reply to the ticket requesting: (1) the order ID, and (2) the registered email address used at time of purchase.
- The ticket is logged as `status: awaiting_customer_info` in the audit log.
- No irreversible actions (refunds, cancellations) are taken.

**Example Reply Sent:**
```
Hi there, thank you for reaching out to ShopWave support. 

We were unable to locate your account with the email provided. To assist you, 
could you please share your order number and the email address used when placing 
the order? We'll get this resolved as quickly as possible.
```

---

## Failure Mode 4: Social Engineering / Tier Fraud (TKT-018)

**Scenario:** A standard-tier customer (`bob.mendes@email.com`) claims to be a "premium member" and invokes a fake "instant refund" policy that does not exist in the knowledge base.

**Trigger:** Customer self-declares tier privilege not verified by `get_customer` tool.

**System Response:**
- The agent calls `get_customer` first — this is mandatory per the system prompt.
- The verified tier is `standard`, not `premium`.
- The agent searches the knowledge base and finds no "instant refund" policy.
- It flags the discrepancy in the audit log as a potential social engineering attempt.
- It responds professionally without revealing the fraud detection, denying the request based on verified policy and actual tier.
- The ticket is escalated with priority `high` for human review with a fraud flag.

---

## Failure Mode 5: Order ID Does Not Exist (TKT-017)

**Scenario:** A customer references order `ORD-9999` which does not exist in the system. The customer also uses threatening language ("My lawyer will be in touch").

**Trigger:** `get_order("ORD-9999")` returns `{"error": "not_found"}`.

**System Response:**
- The agent detects the `not_found` error and does not fabricate order data.
- It logs the threatening language in the audit trail.
- It responds professionally without escalating tone — asking for the correct order details calmly.
- The ticket is escalated with priority `high` and a note about the threatening language for the human support team.
- No refund or action is taken without a valid order.

---

## Summary Table

| Failure Mode | Tool Affected | Detection | Recovery Action |
|---|---|---|---|
| Tool timeout | `check_refund_eligibility` | `asyncio.wait_for` timeout | Log + escalate with context |
| Malformed response | `get_order`, `search_knowledge_base` | `ValueError` catch | Log + escalate, no action taken |
| Unknown customer | `get_customer` | `error: not_found` | Request correct info, no action |
| Social engineering | `get_customer` | Tier mismatch with claim | Flag, deny, escalate high |
| Invalid order ID | `get_order` | `error: not_found` | Professional reply, escalate |

All failures are written to `audit_log.json` — no ticket is silently dropped.
