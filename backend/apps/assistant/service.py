"""Manual tool-use loop on the Messages API (small and easy to follow)."""
import logging

import anthropic
from django.conf import settings
from django.db.models import Count

from apps.core.exceptions import BusinessRuleError
from apps.core.utils import pkt_today

from .client import ai_available, get_client
from .prompts import MANAGER_SYSTEM, OWNER_SYSTEM, VOICE_SUFFIX
from .tools import MANAGER_TOOLS, OWNER_TOOLS, run_manager_tool, run_owner_tool

log = logging.getLogger(__name__)
MAX_TOOL_ROUNDS = 8
GREETINGS = {"hi", "hello", "salam", "assalam o alaikum", "assalam-o-alaikum", "aoa", "hey"}


def _manager_context(user):
    """Facts the assistant knows before calling any tool: its restaurant, date, team and floor size."""
    from apps.accounts.models import User
    from apps.dining.models import DiningTable, Floor
    from apps.menu.models import MenuItem

    tenant = user.tenant
    roles = dict(User.objects.filter(tenant=tenant, is_active=True).values_list("role").annotate(n=Count("id")))
    staff_line = (f"{roles.get('WAITER', 0)} waiters, {roles.get('CASHIER', 0)} cashiers and "
                  f"{roles.get('KDS', 0)} kitchen screen(s)")
    return {
        "restaurant": tenant.name, "city": tenant.city, "business_type": tenant.business_type or "restaurant",
        "name": user.name, "today": f"{pkt_today():%A %d %B %Y}", "staff_line": staff_line,
        "tables": DiningTable.objects.filter(tenant=tenant, is_active=True).count(),
        "floors": Floor.objects.filter(tenant=tenant, is_active=True).count(),
        "menu_items": MenuItem.objects.filter(tenant=tenant, is_active=True).count(),
    }


def _setup(user, voice):
    if user.role == "PLATFORM_OWNER":
        from apps.tenants.models import Tenant

        names = list(Tenant.objects.order_by("name").values_list("name", flat=True))
        system = OWNER_SYSTEM.format(name=user.name, today=f"{pkt_today():%A %d %B %Y}", tenant_count=len(names),
                                     tenant_names=", ".join(names[:30]) or "none yet")
        tools = OWNER_TOOLS
        def runner(name, args): return run_owner_tool(name, args)
    else:
        tenant = user.tenant
        system = MANAGER_SYSTEM.format(**_manager_context(user))
        tools = MANAGER_TOOLS
        def runner(name, args): return run_manager_tool(tenant, name, args)
    return system + (VOICE_SUFFIX if voice else ""), tools, runner


def _create(client, **kwargs):
    """One Messages call. Sends `effort` when configured; if a gateway rejects it, retries once without."""
    if settings.AI_EFFORT:
        try:
            return client.messages.create(**kwargs, output_config={"effort": settings.AI_EFFORT})
        except anthropic.BadRequestError as exc:
            if "effort" not in str(exc) and "output_config" not in str(exc):
                raise
            log.warning("AI gateway rejected output_config.effort; retrying without it")
    return client.messages.create(**kwargs)


def _greeting(user):
    place = user.tenant.name if user.tenant else "RestoPulse+"
    return f"Assalam-o-Alaikum {user.name.split()[0]}! {place} ka AI Assistant hazir hai. Aaj ki sales, refunds ya stock check karein?"


def chat(user, message, history=None, voice=False):
    """Returns {"reply", "tools_used", "model"}. history = [{"role": "user"|"assistant", "content": str}]."""
    text = message.strip()
    if text.lower().strip("!.? ") in GREETINGS:
        return {"reply": _greeting(user), "tools_used": [], "model": "fast-path"}
    if not ai_available():
        raise BusinessRuleError("The AI key is not set. Add ANTHROPIC_AUTH_TOKEN (or ANTHROPIC_API_KEY) to backend/.env.")
    system, tools, runner = _setup(user, voice)
    messages = [{"role": h["role"], "content": str(h["content"])[:4000]} for h in (history or [])[-10:]
                if h.get("role") in ("user", "assistant") and h.get("content")]
    messages.append({"role": "user", "content": text[:4000]})
    used = []
    client = get_client()
    try:
        for _ in range(MAX_TOOL_ROUNDS):
            response = _create(client, model=settings.AI_MODEL, max_tokens=settings.AI_MAX_TOKENS, system=system,
                               tools=tools, messages=messages)
            if response.stop_reason == "refusal":
                return {"reply": "Sorry, I can't help with that one. Ask me about sales, staff, stock or reviews.",
                        "tools_used": used, "model": response.model}
            if response.stop_reason != "tool_use":
                reply = "".join(b.text for b in response.content if b.type == "text").strip()
                return {"reply": reply or "Sorry, I could not answer that.", "tools_used": used, "model": response.model}
            messages.append({"role": "assistant", "content": response.content})
            results = []
            for block in response.content:
                if block.type != "tool_use":
                    continue
                used.append(block.name)
                try:
                    results.append({"type": "tool_result", "tool_use_id": block.id, "content": runner(block.name, block.input or {})})
                except Exception as exc:
                    log.exception("assistant tool %s failed", block.name)
                    results.append({"type": "tool_result", "tool_use_id": block.id, "content": f"Tool error: {exc}", "is_error": True})
            messages.append({"role": "user", "content": results})
        return {"reply": "That needed too many steps. Please ask a narrower question.", "tools_used": used, "model": settings.AI_MODEL}
    except anthropic.AuthenticationError:
        raise BusinessRuleError("The AI key was rejected. Check ANTHROPIC_AUTH_TOKEN in backend/.env.")
    except anthropic.RateLimitError:
        raise BusinessRuleError("The AI service is busy or out of credit. Try again in a minute.")
    except anthropic.APIConnectionError:
        raise BusinessRuleError("Could not reach the AI service. Check the internet connection and ANTHROPIC_BASE_URL.")
    except anthropic.APIStatusError as exc:
        raise BusinessRuleError(f"The AI service returned an error ({exc.status_code}).")
