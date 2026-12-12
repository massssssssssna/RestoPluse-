# RestoPulse+

A multi-tenant cloud platform for restaurants: platform owner console, manager back office and analytics,
waiter tablets, cashier POS, kitchen display, table kiosks and QR guest reviews, with a Claude-powered
text and voice assistant for owners and managers.

| Folder | Stack |
|---|---|
| `backend/` | Python 3.12, Django 5.2, DRF, Channels, PostgreSQL 16+ with FORCE row-level security |
| `frontend/` | Next.js 16, React 19, Tailwind CSS v4, Recharts, livekit-client |

## Run locally

1. Backend: see `backend/README.md` (create the `restopulse` database and `restopulse_app` role, copy
   `backend/.env.example` to `backend/.env`, then `python manage.py migrate`, `seed_demo`, `runserver`).
2. Frontend: copy `frontend/.env.example` to `frontend/.env.local`, set `NEXT_PUBLIC_API_MODE=django`
   and `JWT_SIGNING_KEY` to the same value as the backend secret, then `npm install` and `npm run dev`.

Real `.env` files are never committed. Rotate any key that was ever shared outside `.env`.
