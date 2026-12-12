# RestoPulse+ logo

The RestoPulse+ logo is a **step mark** and a **wordmark**. This file explains how it is built, which colours it uses, and how to use it in the app, slides, receipts and the FYP report.

![RestoPulse+ logo](restopulse-logo-on-paper.png)

## 1. Idea

- **Four plates rising corner to corner.** They read as a pulse climbing up, like orders moving along a kitchen ticket rail: table, waiter, kitchen, cashier.
- **The three lower plates fade from light to solid.** This shows activity building up as an order moves through the restaurant.
- **The top plate is copper and has a "+" cut out of it.** This is the "+" in RestoPulse+. It stands for the extra layer on top of a normal POS: analytics, the AI assistant and the audit ledger.
- **Square plates with soft corners** look like receipt paper and POS keys. They make the mark feel like a tool, not a gadget.

## 2. Construction

The mark is drawn on a **32 × 32 unit grid**. All corners use radius **1.6**.

| Part | Position (x, y) | Size | Fill |
|---|---|---|---|
| Plate 1 | 1, 24 | 7 × 7 | Base colour at 35% opacity |
| Plate 2 | 8, 17 | 7 × 7 | Base colour at 60% opacity |
| Plate 3 | 15, 10 | 7 × 7 | Base colour at 100% |
| Plate 4 (plus) | 22, 1 | 9 × 9 | Copper `#9A4A2C`, with a 1.2-unit-thick "+" cut out |

- The plates step up diagonally by 7 units at a time.
- The top plate is larger (9 instead of 7), so the copper accent leads.
- The "+" is cut out, not painted. The background shows through it on any surface.

**Wordmark**

- Text: "RestoPulse", set in **Plus Jakarta Sans Bold (700)** with letter-spacing −0.02em.
- A small **superscript "+"** in copper follows the text.
- In the app, the wordmark size is **0.62 × the mark height**, and the "+" is 0.42 × the mark height.
- The gap between the mark and the wordmark is about **0.35 × the mark height**.

## 3. Colours

| Name | Hex | Use |
|---|---|---|
| Culinary Ink | `#161618` | Mark and wordmark on light backgrounds |
| Paper | `#F8F7F4` | Mark and wordmark on dark backgrounds; the app canvas |
| Copper | `#9A4A2C` | The "+" plate and the superscript "+". Use it nowhere else in the logo. |
| Charcoal | `#0E0F11` / `#161618` | Dark backgrounds: landing hero, kitchen screen, app icon |

The copper is a muted terracotta on purpose. Bright orange, neon, gradients and glow effects are not part of the brand.

## 4. Versions

| File | Use |
|---|---|
| `restopulse-logo.svg` / `restopulse-logo.png` | Main logo, dark ink, transparent background (light pages, report, slides) |
| `restopulse-logo-light.svg` | Logo for dark backgrounds (paper-coloured ink) |
| `restopulse-logo-on-paper.png` | Logo on the paper background, with clear space (cover pages) |
| `restopulse-logo-dark.png` | Logo on charcoal, with clear space (dark slides) |
| `restopulse-mark.svg` / `restopulse-mark-1024.png` | Mark only, dark ink, transparent |
| `restopulse-mark-light.svg` / `restopulse-mark-dark-1024.png` | Mark only, for dark backgrounds |
| `restopulse-app-icon.svg` / `restopulse-app-icon-512.png` | Rounded charcoal tile: favicon, app icon, social avatar |

- The SVG wordmarks are converted to outlines, so they look right on any computer, even without the font installed.
- The PNGs are exported at 4× (the app icon at 8×).

## 5. Clear space and minimum size

- **Clear space:** leave at least the width of one small plate (7 units, about 22% of the mark height) empty on every side. No text, edges or other logos should come inside it.
- **Minimum size:**
  - Full logo: 20 px tall on screen, or 6 mm tall in print.
  - Mark only: 16 px (the favicon uses the app icon version).
  - Thermal receipt: 18 px mark with the wordmark next to it (as on the 76 mm receipt).

## 6. Do

- Use the dark logo on light backgrounds and the light logo on dark ones.
- Keep the copper "+" plate copper on both versions.
- Use the mark alone where space is small: favicon, app icon, receipt header, sidebar.
- Scale the logo as one piece, keeping its proportions.

## 7. Don't

- Don't recolour the plates (no rainbow, gradients, neon or glow).
- Don't rotate, stretch, skew or re-order the plates.
- Don't fill in the "+" cut-out, and don't swap it for an emoji or icon.
- Don't add shadows, outlines or glass effects.
- Don't put the logo on busy photos without a solid panel behind it.
- Don't retype the wordmark in another font.

## 8. In code

- React component: `frontend/src/components/brand/Logo.tsx`. It exports `LogoMark` (mark only) and `Logo` (mark, wordmark and optional subtitle).
  - `tone="ink"` gives the light-background version.
  - `tone="light"` gives the dark-background version.
- Favicon: `frontend/src/app/icon.svg`.
- The statement PDF draws the same mark with reportlab, in `backend/apps/analytics/services/statement.py`.
