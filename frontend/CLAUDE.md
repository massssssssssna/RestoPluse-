# RestoPulse+ Frontend Engineering Contract (CLAUDE.md)

> **Single Source of Truth:** Read `../RestoPulse_Master_Specification.pdf` (v2.0, 21 pages) in full before writing features.
> **Stack:** Next.js 16.5 App Router · React 19 · TypeScript 5 · Tailwind CSS v4 · Lucide React · Recharts · `qrcode.react`
> **Backend Contract:** Upcoming **Python 3.12 + Django 5 + DRF + Django Channels + PostgreSQL 16 (FORCE RLS)** — build mock-first against `src/lib/types/domain.ts` so switching to live Django later requires **zero UI refactoring**.

---

## 1. Strict Anti-AI-Slop Visual Rules ("Warm Slate & Culinary Ink")
You MUST make this look like authentic, bespoke enterprise hospitality software (Toast POS / Square for Restaurants / Stripe / Linear) — NEVER generic AI output:
- **Design Tokens Already Configured in `src/app/globals.css`:**
  - Canvas `#F8F7F4` (`bg-canvas`), Surfaces `#FFFFFF` (`bg-surface`), Subtle `#F3F1EC` (`bg-surface-subtle`), 1px Hairline Borders `#E2DED6` (`border-hairline`)
  - Primary Ink `#161618` (`text-ink`), Secondary `#4B4A46` (`text-ink-secondary`), Muted `#66645E` (`text-ink-muted`)
  - Accent Terracotta Copper `#9A4A2C` (`bg-accent`, `text-accent`) — restrained use for primary CTAs & active nav only
  - Semantic Muted Status: Green `#3F6A4C`, Ochre `#8F6624`, Brick `#9E3B31`, Slate `#4E6278`
  - Type: **Archivo** everywhere (`font-poster` = the same family set narrow and heavy, for landing/login headlines). JetBrains Mono is for numbers only, never for labels
  - Kitchen ticket paper `#F3EEE4` (`ticket-paper`, `ticket-edge`) is the brand motif: KDS rail, landing hero, login
  - **Dark Mode is STRICTLY EXCLUSIVE to `/kitchen` Wall-LCD KDS** (plus the landing hero/journey/footer and the login side panel)
- **STRICT BLACKLIST (NEVER DO THESE):**
  - ZERO purple/indigo/blue/pink neon gradients (`from-purple-*`, `to-blue-*`, gradient buttons, glow rings)
  - ZERO glassmorphism floating orbs or frosted dark SaaS hero sections
  - ZERO emoji clutter in navigation, KPI labels, headers, or badges — use thin-stroke `lucide-react` icons (`strokeWidth={1.75}`)
  - ZERO bloated heavy shadows — use crisp 1px borders (`border-hairline`) and tonal surface elevation
  - ZERO glass, gloss, sheen, gradient cards, floating bubbles, light ribbons or glows. Surfaces are flat: `panel` (1px border) and `field`
  - ZERO small label above a heading, section numbers (01/02/03), uppercase letter-spaced labels, or italic serif headlines
  - ZERO coloured bar down one side of a card, card inside a card, auto-scrolling strips or pulsing dots
  - ZERO text under 12px on screen (printed receipts excepted); muted text must pass 4.5:1
  - Check with `npx impeccable detect http://localhost:3000` (https://github.com/pbakaus/impeccable) before a design PR
  - ZERO unaligned numbers — ALL `PKR` prices, order numbers (`#RP-1042`), timers, and stock weights MUST use `.tabular-nums-mono` (`JetBrains Mono` + `tabular-nums`) formatted via `src/lib/format.ts` (`Asia/Karachi` PKT UTC+5)

---

## 2. Hardware & Responsive Compatibility Matrix (Mandatory per Portal!)
1. **`/kitchen` (KDS — Max 1 Active Login per Restaurant):**
   - Built for **24"–55" Wall-Mounted Kitchen LCD / TV (16:9 Landscape, 1080p/4K)**.
   - 4 ticket columns at 1080p / 5–6 columns at 1440p–4K; ZERO outer page scroll; bold 22px+ dish quantities; live elapsed timers; Web Audio API chime + mute/test; fullscreen toggle; **STRICTLY ZERO PRICES OR REVENUE ANYWHERE**.
2. **`/table` (Per-Table Dedicated Login Kiosk):**
   - Built for **10"–11" Table-Mounted iPad / Android Pad** (Landscape primary + Portrait support — NOT a tiny phone layout!).
   - Locked restaurant + floor + table badge, 2-column dish photo grid, persistent 320px right order tray + live kitchen progress tracker, Call Waiter & Request Bill buttons, Staff PIN exit guard.
3. **`/owner` & `/manager`:**
   - **Fully fluid across Laptop / Desktop + Tablet + Mobile (`360px` to `4K`)** — collapsible nav drawer on mobile, responsive tables→stacked cards on `/owner`, 2×2 KPIs + full-width charts on mobile `/manager`, slide-over/bottom-sheet AI Text+Voice drawer.
4. **`/cashier` (Multi-Cashier Shift-Based POS):**
   - **Desktop / POS Terminal / Laptop Landscape Split-Screen (`1024px+`)**: Active shift banner, Left queue (Unpaid / Paid Today), Right checkout (Loyalty lookup, discount, cash/change, **76mm Thermal Receipt + 52mm single-use Feedback QR preview/print**), and **Mandatory Refund Reason Modal** (NEVER expose a Delete button on paid orders!).
5. **`/waiter` (Multi-Waiter `1..N`):**
   - **Handheld Tablet (Primary, 7"–11") + Mobile Smartphone (`375px+`)**: Floor/table status map, high-speed touch order pad (`>=48px` targets), sync with `/table` self-orders, live Ready alerts, own order history.
6. **`/review` (Public Verified QR Guest Feedback — Smart-Dine 4-Step Flow):**
   - **Mobile-First + Tablet Compatible (`max-w-xl` centered, zero horizontal scroll)**.
   - Supports `/review?token=...` AND `/review?preview=1` dev preview mode!
   - Must display Verified Paid Receipt Banner (Restaurant Name, Order `#RP-1042`, Floor/Table, immutable `"Served by [Waiter Name]"` snapshot, PKT time) + 4 steps: (1) Overall 1–5 Stars, (2) Mandatory rating + optional note per ordered dish, (3) 5 optional aspects (`Taste`, `Service Speed`, `Cleanliness`, `Staff Hospitality`, `Value for Price`), (4) Written comment (3–1800 chars, EN/Urdu/Roman Urdu) + all 5 token states (`Loading`, `Valid`, `Already Used`, `Expired/Invalid`, `Submitted`).

---

## 3. Non-Negotiable Domain & Business Rules
- **NO Subscription Checkout / Payment Gateways** (deferred — Owner manually creates restaurants + Manager logins with `registered_at` & auto-deactivation `expires_at`: +1M/+2M/+3M/custom).
- **STRICTLY ONE Active KDS Login per Restaurant:** Disable "Add KDS" when 1 active KDS exists; allow credential edit/rotation only.
- **4-Category Menu Matrix (`/manager`):** Strictly **Sales Volume (X-Axis) × Menu Selling Price in PKR (Y-Axis)** — **NO PROFIT MARGIN AXIS!** Explicitly highlight `Q3_OVERPRICED_SLOW` (*expensive dishes not selling*) and plot 0-sale active dishes cleanly at `X = 0`.
- **Immutable Static History ("Abdullah → Hamza" Rule):** Renaming, reassigning, or deactivating a staff member or menu item in live tables MUST NEVER change historical `actor_name_snapshot`, `item_name_snapshot`, or `unit_price_snapshot` inside History or Receipts.
- **Audited Refunds:** Paid orders can never be deleted. Refunding requires a Reason Category + written note (`>= 15 chars`), appends to `RefundLedgerEntryDTO`, appears in Manager's Refund Audit tab, and updates `Net Revenue = Gross Sales - Total Refunds`.
- **AI Text & LiveKit Voice Drawer:** Visible **ONLY** on `/owner` and `/manager` (STRICTLY hidden on `/waiter`, `/cashier`, `/kitchen`, `/table`, `/review`). Auto-displays the active restaurant's name and supports bilingual English / Urdu / Roman Urdu.

---

## 4. Next.js 16 Architectural Conventions (Preserve These!)
- Use **`src/proxy.ts`** (Next.js 16 network boundary) — do NOT create legacy `middleware.ts`.
- Keep `src/app/layout.tsx` and route `page.tsx` wrappers as **Server Components**; push `'use client'` down into interactive feature components.
- Keep using the pre-installed self-hosted `@fontsource-variable/*` fonts in `src/app/layout.tsx` (do NOT replace with `next/font/google` so offline builds never fail).
- Import directly from source modules — do NOT create giant barrel `index.ts` files.
- Keep ALL shared domain types strictly inside `src/lib/types/domain.ts` and mock data adapters inside `src/lib/mock/`.
- Verify zero TypeScript errors (`npx tsc --noEmit`) and clean production build (`npm run build`) after every pass.

---

## 5. Execute in 6 Focused Passes (See Spec Section 12.2)
1. **Pass 1:** Design System UI primitives (`src/components/ui/`), Unified `/login` + Role Switcher, `src/proxy.ts` portal guard, and seeded multi-tenant mock store (Islamabad + Lahore tenants, Abdullah/Hamza snapshots, refund entries).
2. **Pass 2:** Responsive `/owner` SaaS Console (Tenants table→cards, Provisioning Drawer with `expires_at` presets, Extend/Suspend, Immutable Platform Audit Log).
3. **Pass 3:** Responsive `/manager` Overview, KPI Strip, all 8 Manager Graphs (Recharts) & interactive **4-Category Volume × Price Matrix**.
4. **Pass 4:** Manager Back-Office (Menu/Recipes, Raw Inventory/Stock Ledger, Floors/Tables with per-table Email+Password generator, Staff/Shifts with Max-1-KDS guard) + `/waiter` (Tablet/Mobile) + `/table` (iPad Kiosk).
5. **Pass 5:** Desktop `/cashier` Split POS (Shifts, Loyalty, 76mm Receipt + 52mm QR print, **Mandatory Refund Reason Modal**, Immutable History) + **Large Wall-LCD 16:9 Dark `/kitchen` KDS** (Audio Chime, Zero Prices).
6. **Pass 6:** Owner/Manager-only AI Text+Voice Drawer + Mobile/Tablet Smart-Dine 4-Step `/review` (`?token=...` & `?preview=1`) + Full Anti-AI-Slop & Responsive QA Audit.
