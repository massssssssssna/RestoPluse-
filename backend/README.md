# RestoPulse+ Backend

Django 5 + Django REST Framework + Django Channels + PostgreSQL 16.
It serves the 7 portals in `../frontend` and follows `../RestoPulse_Master_Specification.pdf`.

## Folder layout

The layout follows the Smart-Dine and Haji-Cafe style: one folder per module, and each file does one job.

| Smart-Dine / Haji-Cafe file | Django file here | What it holds |
|---|---|---|
| `router.py` | `views.py` + `urls.py` | HTTP endpoints |
| `schemas.py` | `serializers.py` | Request/response shapes (match `frontend/src/lib/types/domain.ts`) |
| `service.py` | `services.py` (or `services/` folder) | Business rules, all writes |
| `repository.py` | `selectors.py` | Read-only queries |
| `models` / Prisma | `models.py` | Database tables |

```
backend/
├── config/              settings.py, urls.py, asgi.py (HTTP + websockets)
├── apps/
│   ├── core/            RLS context (db.py), JWT + tenant guard, permissions, errors, seed data
│   ├── tenants/         Platform owner: restaurants, expiry, suspend, lifecycle log
│   ├── accounts/        Users, login/logout, staff (waiters, cashiers, exactly 1 KDS)
│   ├── dining/          Floors, tables + kiosk logins, call-waiter / bill requests, /table kiosk API
│   ├── menu/            Categories, dishes, recipes (ingredient x quantity x yield)
│   ├── inventory/       Ingredients, atomic stock deduction, immutable stock ledger
│   ├── orders/          Orders, KDS bump, cashier shifts, payments, loyalty, audited refunds
│   │   └── services/    ordering.py · kitchen.py · billing.py · refunds.py
│   ├── expenses/        Daily overheads ledger
│   ├── reviews/         52mm QR tokens, public 4-step review, Claude sentiment
│   ├── analytics/       All 9 graphs from spec section 08 (revenue, matrix, peak hours, …)
│   ├── assistant/       Owner/Manager Claude chat (read-only tools) + LiveKit voice token
│   ├── audit/           Immutable audit events
│   ├── realtime/        Channels consumers: ws/kds/{tenant}/ and ws/orders/{tenant}/
│   └── dbsecurity/      Migration that adds FORCE RLS policies + history triggers
├── scripts/             create_database.sql, reset_dev_db.sql
└── tests/               25 API, database and websocket tests
```

## How the hard rules are enforced

| Rule from the spec | Where |
|---|---|
| Tenant isolation | Every tenant table has `FORCE ROW LEVEL SECURITY`. The tenant is set per request in `core/authentication.py` with `set_config('app.current_tenant_id', …)`. With nothing set, queries return zero rows. |
| Expiry and auto-off | `TenantJWTAuthentication` checks every request and returns `403 TENANT_ACCESS_EXPIRED`. `python manage.py expire_tenants` flips overdue restaurants (run it from Task Scheduler). |
| Exactly 1 active KDS | Partial unique index `one_active_kds_per_tenant` plus a `409 KDS_LIMIT_REACHED` check in `accounts/services.py` |
| Immutable history (the Abdullah to Hamza case) | `prevent_history_mutation()` trigger on orders, items, payments, refunds, stock, expenses, reviews and audit. Snapshot columns can never change, and DELETE is blocked (SQLSTATE 42501). |
| No deleting paid orders | There is no delete endpoint. Refunds write `refund_ledger` with a reason category and a note of at least 15 characters. |
| Atomic stock | `inventory/services.py::deduct_recipe_stock` locks the needed ingredient rows in sorted id order (`SELECT … FOR UPDATE`) when the KDS moves an order to PREPARING. |
| Zero prices on KDS | `KdsOrderSerializer` has no money fields, on both REST and websocket. |
| Idempotent checkout | `POST /orders/{id}/pay` needs an `Idempotency-Key` header. A repeat returns the first result. |
| 4-category matrix (no profit axis) | `analytics/services/menu.py`: median price × median units sold, and 0-sale dishes still plot |
| AI only for Owner/Manager | `assistant/views.py` permission. The tools are read-only and scoped to the tenant. |

## First-time setup (Windows, PowerShell)

```powershell
cd D:\FYP\backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# 1. Create the app role + database (as the postgres superuser, once)
psql -U postgres -h 127.0.0.1 -v app_password="'<same as DB_PASSWORD in .env>'" -f scripts\create_database.sql

# 2. Tables, RLS policies, triggers
python manage.py migrate

# 3. Demo data (7 restaurants, 30 days of Savory Grill orders)
python manage.py seed_demo

# 4. Run (HTTP + websockets on one port)
python manage.py runserver 8000
```

API docs: http://localhost:8000/api/docs/ · Schema: http://localhost:8000/api/schema/

Demo logins (password `demo1234`): `owner@restopulse.pk`, `ayesha@savorygrill.pk` (manager),
`ali@savorygrill.pk` (waiter), `bilal@savorygrill.pk` (cashier), `kitchen@savorygrill.pk` (KDS), `t05@savorygrill.pk` (table kiosk).

Start again from an empty database: `psql -U postgres -h 127.0.0.1 -f scripts\reset_dev_db.sql`, then `migrate` and `seed_demo`.

Tests: `python manage.py test tests`. The DB role needs `CREATEDB` (the setup script grants it).

## AI (Claude)

- Settings are in `.env`: `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` for a gateway such as FableAI, or `ANTHROPIC_API_KEY` for Anthropic directly.
- The model is `AI_MODEL` (default `claude-sonnet-5-5`; any Claude id your key or gateway serves). `AI_EFFORT=low` keeps chat and voice answers quick.
- `POST /api/v1/assistant/chat {message, history?, voice?}` runs a manual tool-use loop (`assistant/service.py`). Claude can only call read-only tools (`assistant/tools.py`), and every number comes from Python.
- Review sentiment (`reviews/sentiment.py`) uses the same model. If no key is set, it falls back to star-based rules, so a guest can always submit.
- Voice: `POST /api/v1/assistant/voice-token` returns a LiveKit room token. The speech worker lives in `voice_worker/` (Silero VAD → Deepgram STT → the same Django assistant → Cartesia TTS). Run it next to Django:
  ```
  pip install -r requirements-voice.txt
  python -m voice_worker.agent dev
  ```
  It needs `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `DEEPGRAM_API_KEY` and `CARTESIA_API_KEY` in `backend/.env`. Only managers and the platform owner can talk to it, and it re-checks the login on every turn.

## Main endpoints (`/api/v1/`)

| Area | Endpoints |
|---|---|
| Auth | `auth/login` · `auth/refresh` · `auth/logout` · `auth/me` |
| Owner | `owner/summary` · `owner/tenants/` · `owner/tenants/{id}/extend|suspend|reactivate|reset-manager-password` · `owner/lifecycle/` |
| Staff | `staff/` · `staff/{id}/` · `staff/{id}/deactivate|reactivate|password` |
| Dining | `dining/floors/` · `dining/tables/` (POST creates the kiosk login) · `dining/tables/{id}/credentials` · `dining/requests/` |
| Table kiosk | `table/session` · `table/menu` · `table/orders` |
| Menu | `menu/categories/` · `menu/items/` (with `recipe`) |
| Inventory | `inventory/ingredients/` · `…/{id}/purchase` · `…/{id}/adjust` · `inventory/ledger/` |
| Orders | `orders/` · `orders/{id}/items` · `…/cancel` · `…/kitchen` (`bump`/`recall`) · `…/pay` · `…/refund` · `kds/tickets` |
| Cashier | `shifts/current` · `shifts/open` · `shifts/close` · `shifts/` · `loyalty/` · `refunds/` |
| Finance | `expenses/` |
| Reviews | `reviews/public?token=…` (GET/POST, no login, `?preview=1`) · `reviews/` |
| Analytics | `analytics/kpis|revenue|matrix|dishes|peak-hours|refunds|sales-vs-expenses|sentiment|forecast|inventory-alerts` (`?range=today|7d|30d|90d` or `?from=&to=`) |
| Audit | `audit/` |
| Websockets | `ws/kds/{tenant_id}/` (KDS, manager) · `ws/orders/{tenant_id}/` (staff; a kiosk only gets its own table). Auth: `?token=<access>` or the `rp_access` cookie. |

Errors always look like `{"error": {"code": "…", "message": "…", "fields"?: {…}}}`. Money is always sent as a decimal string.
