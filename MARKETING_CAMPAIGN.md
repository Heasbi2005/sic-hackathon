# V-Inventory — Marketing Campaign & Graphic Design Blueprint

> **Product:** V-Inventory — Intelligent Inventory & Distribution Management System  
> **Version:** V2.0 · **Owner:** Eng. Wael Bahansi · **Built by:** AI Village  
> **Market:** Egypt & Arab region · **Segment:** FMCG (Fast-Moving Consumer Goods) wholesalers & distributors  
> **Grade:** Enterprise · **Language:** Arabic-first (RTL) with English numerals

This document is the single source of truth for marketing, branding and graphic-design work around V-Inventory. It consolidates every feature, benefit, visual identity rule and messaging angle needed to plan and execute a marketing campaign.

---

## 1. Brand identity

### 1.1 Brand name & tagline options

- **Brand name:** V-Inventory
- **Arabic descriptor:** نظام V-Inventory لإدارة المخازن
- **Core tagline (AR):** "أسهل تطبيق مخزون على الإطلاق — مخزونك تحت السيطرة في دقائق."
- **Core tagline (EN):** "The easiest inventory app ever — your stock under control in minutes."
- **Alt taglines:**
  - "لا خسائر خفية — بيع بثقة، اربح بدقة."
  - "من استلام البضاعة إلى التقرير المالي — منصة واحدة."
  - "المخزون، المبيعات، المرتجعات، الأرباح — في لوحة واحدة."

### 1.2 Brand personality

- **Professional, precise, trustworthy** — enterprise-grade, no gimmicks.
- **Arabic-native** — not a translated tool; built for Arab wholesalers.
- **Anti-loss mindset** — the product's hero promise is preventing invisible losses.
- **Modern & clean** — indigo brand, generous whitespace, calm surfaces.
- **Effortless** — the #1 brand promise is "easiest inventory app ever": zero training, minutes to set up, runs on a phone.

### 1.3 Logo usage

- Logo asset: `/assets/aistudio/vhublogoBG_7454c07d.png`
- Always place on white card with subtle border `#DDE3F0` and rounded corners (8–12px).
- Minimum clear space: 8px around the mark.
- Do not place on busy backgrounds; prefer `#F5F6FA` or white.

---

## 2. Value proposition & USPs

### 2.1 The one-line pitch

> "V-Inventory is the easiest inventory app ever — built for Arab FMCG distributors. Set up in minutes, run your whole warehouse from your phone, and block losses before they happen with penny-precise finance, FEFO batch tracking, anti-loss guardrails and discount-locked returns — all synced live to Google Sheets & Drive."

### 2.2 Unique selling points (USPs)

0. **Easiest inventory app ever** — zero-training onboarding, Arabic-native UI, barcode scan-to-add in seconds, mobile-first bottom navigation, and a clean RTL layout. Anyone can run it on day one.
1. **Anti-Loss Guardrail** — physically prevents selling below true net cost (`C_net`). No other tool in this segment does this in real time.
2. **Discount-Locked Returns** — refunds locked to the historical discounted rate, eliminating the #1 hidden loss in warehouses.
3. **Penny-precise finance** — cent-based arithmetic; no floating-point drift; WAC; pro-rata invoice discounts with penny adjustment.
4. **FEFO batch tracking** — expiry-aware stock rotation with color-coded urgency (30/60/90 days) and quarantine isolation.
5. **Hybrid cloud storage** — Google Sheets as the authoritative database + Google Drive backups; no vendor lock-in, data you own.
6. **Single-owner strict security** — Google OAuth with PKCE; only the verified owner can access; 403 for everyone else.
7. **Arabic-first RTL** — native Arabic UI, Cairo/IBM Plex Sans Arabic, Western numerals, RTL-aware layouts.
8. **All-in-one** — inventory, POS, invoices, returns, audits, reorder, analytics, P&L in one platform.

### 2.3 Pain points solved

| Pain point (customer) | V-Inventory solution |
| Too complex, needs training / IT | Easiest inventory app ever — zero training, Arabic-native, mobile-first |
| Selling at a loss without noticing | Real-time anti-loss guardrail blocks below-cost sales |
| Returns refunded at full price causing hidden losses | Discount-locked returns use historical net rate |
| Expired stock sold or wasted | FEFO auto-selects earliest expiry; color alerts |
| Damaged goods mixed with sellable stock | Isolated damaged/quarantine stores |
| Inaccurate cost after discounts | Pro-rata invoice discount → true `C_net` per piece |
| Floating-point money errors | Cent-based penny arithmetic |
| Data loss / no backup | Google Sheets authoritative + Drive backups |
| Multi-user chaos / unauthorized access | Strict single-owner Google auth + RBAC |
| Manual Excel chaos | Live sync to Google Sheets (14+ tabs) |
| No reorder visibility | Smart reorder alerts in pieces & cartons with cost |

---

## 3. Target audience & personas

### 3.1 Primary segments

- **FMCG wholesalers & distributors** (Egypt & Arab markets) — the core ICP.
- **Trading companies** managing multiple brands (PepsiCo, Edita, Cadbury, Nestlé, Juhayna, Domty, Almarai, Chipsy, etc.).
- **Retail chain suppliers** with route-based distribution (delegates, vehicles, routes).
- **Pharma/cosmetics/food distributors** needing expiry (FEFO) control.

### 3.2 Buyer personas

**Persona A — "The Owner-Operator" (primary buyer)**
- Age 35–55, runs a family trading business.
- Pain: loses money on returns and mispriced sales; can't trust Excel.
- Cares about: profit visibility, loss prevention, simple Arabic UI.
- Decision driver: "Will this stop my losses?"

**Persona B — "The Warehouse Manager"**
- Age 28–45, manages stock, batches, expiry.
- Pain: expired stock, mixed damaged goods, manual counts.
- Cares about: FEFO, audit, reorder alerts, barcode scanning.
- Decision driver: "Will this make daily work faster and accurate?"

**Persona C — "The Accountant"**
- Age 30–50, tracks invoices, P&L, returns credits.
- Pain: discount allocation errors, refund miscalculation.
- Cares about: cent-precise money, reports, exports.
- Decision driver: "Are the numbers trustworthy to the penny?"

---

## 4. Feature catalog (marketing-ready)

### 4.1 Inventory & stock management

- Unlimited products with SKU, barcode + additional barcodes (carton barcode, GTIN).
- Brand, category, unit, base unit, purchase unit, selling unit.
- Pieces-per-carton with bidirectional carton↔piece conversion.
- Min stock limit (reorder point) and stock status (available / low / out).
- Location tracking.
- Batch tracking: batch number, production date, expiry date, supplier, purchase invoice link, received & remaining quantity, unit cost, status (active/depleted/expired/quarantine).
- Damaged & quarantine quantities fully isolated from sellable stock.
- Barcode/QR scanning via camera (EAN-13, UPC, QR) in seconds.

### 4.2 Purchasing & receiving (Stock In)

- Receive goods by carton or piece with auto conversion.
- Carton price → auto unit cost; piece price fallback.
- Per-line discounts (percent or fixed) + invoice-level discount.
- Pro-rata distribution of invoice discount across lines.
- WAC recalculation on receipt.
- Expiry & batch capture at receiving.
- Supplier & delegate linkage.

### 4.3 Quick sell / POS

- Fast cashier interface: barcode scan or smart search.
- Sell by piece or carton, wholesale or retail price.
- Per-line discounts (percent/fixed) + invoice discount + additional charges (shipping/handling).
- Payment status: paid / credit / partial.
- Real-time anti-loss guardrail (hard block below `C_net`).
- Admin approval flow for overridden losses.

### 4.4 Returns engine

- Customer returns: back to stock (resaleable) or damaged store.
- Supplier returns: deduct stock + record credit.
- Discount-locked refund rates (historical net sell/buy).
- Disposition routing: resaleable / damaged / quarantine.
- Original invoice & line item linkage for audit trail.
- Status: confirmed / pending.

### 4.5 Invoicing

- Professional purchase & sales invoices.
- Thermal printer + A4 formats, commercial/tax compliant.
- PDF export (html2pdf) and Excel/CSV export.
- Invoice list with filters, status, payment status.
- Unified invoice summary view.

### 4.6 Inventory audit

- Daily / weekly / monthly / custom cycles.
- Book vs. counted comparison per item.
- Surplus/shortage with valuation (diff × cost).
- Status: matched / surplus / shortage.
- Draft → confirmed (applies to balances) → cancelled.
- Audit history & deletion of drafts.

### 4.7 Reorder & alerts

- Smart reorder alerts: deficit in pieces & cartons, suggested order qty, estimated cost.
- Urgency tiers: out of stock / critical / warning.
- Sorted by severity.
- Audio alert tones (Web Audio API) with mute toggle.
- Stock expiry alerts (≤30/60/90 days) shared across dashboard & inventory filters.

### 4.8 Movements log

- Every inbound, outbound, audit adjustment, customer/supplier return logged.
- Reference number, party, performer, timestamp (to the second).
- Previous → new stock delta per movement.

### 4.9 Dashboard & analytics

- 5 compact KPIs: products, total quantity, low stock, out of stock, stock valuation.
- Period filters: today / 7 days / 30 days / month (Cairo calendar boundaries).
- Confirmed-invoice sales columns.
- Category value donut; inbound/outbound comparison.
- Top movers & top suppliers.
- Stock alerts linking to filtered inventory.
- Empty states & accessible chart alternatives (keyboard/touch).
- No fabricated data — only confirmed invoices, actual cost value, real movements.

### 4.10 Profit & loss

- Financial summary with confirmed sales, cost, profit.
- Margin analysis per product/line.
- (Historical cost not stored on sales items, so exact historical profit is deliberately not claimed — honest reporting.)

### 4.11 Companies & delegates hub

- Companies: brand/manufacturer/distributor, country, contact, phone, category, active flag.
- Sales delegates: company link, route, vehicle plate, phone, active flag.
- Suppliers with categories, contact, total supplied count, notes.

### 4.12 Settings & administration

- User management: admin / viewer, active / deactivated / invited, invitation tokens with expiry.
- Google Workspace connection status, sync status, errors.
- Manual sync trigger, last sync timestamp.
- Drive backup creation (spreadsheet + JSON).
- Private Drive attachments upload (≤5 MB, doc/image types).
- JSON & Excel exports (current data).
- Sound mute toggle.
- Migration import (from `data/migration-inventory.json`).

### 4.13 Security

- Google authorization-code login with PKCE, nonce/state verification, verified Google JWTs.
- Opaque 7-day HttpOnly/Secure/SameSite cookie.
- Strict single-owner: only verified owner email authenticates; others get 403, no session, no Google resource creation.
- Every protected route re-verifies owner server-side.
- RBAC: admin vs viewer.
- Rate limiting & lockout.
- Credentials never returned to frontend; OAuth client secret is a Cloudflare secret.
- Runtime errors log bounded operation codes only (no secrets/bodies/stack traces).

### 4.14 Cloud & storage

- Google Sheets authoritative (14+ tabs, `V2_` prefix, Arabic columns).
- Google Drive: private uploads + backups (spreadsheet + JSON).
- Durable Object serialization + idempotency + journal recovery for ambiguous writes.
- Atomic Sheets batches (one batch per operation).
- Coalesced background sync; status every 30s.
- Local JSON for dev/tests; corrupt files fail closed (no silent seed replacement).

---

## 5. Visual identity & graphic design guide

### 5.1 Color system (brand palette)

Use these as the design tokens for all marketing assets.

**Primary brand**
| Name | Hex | Role |
|---|---|---|
| Brand Indigo | `#5148D8` | Primary CTA, links, active nav, focus ring |
| Brand Hover | `#433BBF` | Hover state |
| Brand Subtle | `#EEF0FF` | Highlight backgrounds, selected rows |

**Neutrals**
| Name | Hex | Role |
|---|---|---|
| App BG | `#F5F6FA` | Page/canvas background |
| Surface | `#FFFFFF` | Cards, panels |
| Text Primary | `#151D3B` | Headlines, body |
| Text Muted | `#69738D` | Secondary text, captions |
| Border | `#DDE3F0` | Dividers, card borders |
| Slate 300 | `#C6CEE0` | Scrollbars, subtle lines |
| Slate 400 | `#8690A8` | Inactive icons |

**Status**
| Name | Hex | BG | Role |
|---|---|---|---|
| Success | `#159B62` | `#EAF7EE` | Inbound stock, profit, OK |
| Warning | `#D99A35` | `#FDF6E9` | Low stock, expiring, cautions |
| Error | `#DC5252` | `#FDF0F0` | Out of stock, loss, expired |
| Info | `#5148D8` | `#EEF0FF` | Informational |

**Marketing gradient suggestion:** linear 135° from `#5148D8` to `#372F9C` (indigo-600 → indigo-800) for hero sections. Accent highlight in `#159B62` (success green) for "profit/anti-loss" callouts. Warning amber `#D99A35` for "expiry/reorder" callouts.

### 5.2 Typography

- **Headings & UI:** IBM Plex Sans Arabic (primary), Cairo (fallback).
- **Numbers & codes:** tabular figures (IBM Plex Sans Arabic/Cairo with `font-variant-numeric: tabular-nums`).
- **Identifiers** (invoice numbers, SKUs, barcodes): LTR-isolated, right-aligned within RTL.
- **Weights:** 400 (body), 500 (labels), 600 (subheads), 700 (headings/CTAs).
- **Base size:** 15px root; body 0.925rem; captions 10–11px uppercase tracking-wide.
- **Digits:** always Western/English (0–9), never Arabic-Indic, for consistency in tables.

### 5.3 Shape, spacing & elevation

- **Radius:** controls 8px (`rounded-xl`), surfaces 12px (`rounded-2xl`/`3xl` clamped to 12px). Nothing rounder.
- **Borders over shadows:** 1px `#DDE3F0` borders; shadows subtle (slate-900 based, 3–14% opacity).
- **Spacing scale:** 4px base (Tailwind default); cards padding 12–24px; page padding 12–32px responsive.
- **Iconography:** Lucide (line icons, 1.5–2px stroke), 20–24px in nav, 16–18px inline.
- **Motion:** 200ms ease-in-out transitions; respect `prefers-reduced-motion`.

### 5.4 Layout & RTL rules

- Direction: `dir="rtl"` everywhere; Arabic-first.
- Sidebar on the **right** (RTL), content flows left.
- Mobile: bottom navigation bar; sidebar as modal dialog with focus trap & Escape.
- Min touch target: 44×44px.
- Max content width: 1280px (`max-w-7xl`).
- Responsive breakpoints: 375 / 768 / 1024 / 1440px (tested).

### 5.5 Imagery & iconography style

- Clean product photography on white or `#F5F6FA` backgrounds.
- Dashboard screenshots as hero proof (real data, no mockups).
- Use color-coded status badges (emerald/amber/rose) consistently.
- Avoid stock photos of generic warehouses; prefer real UI screenshots and abstract data visualizations.
- Charts: donut + bar, capped at 31 points, with accessible alternatives.

### 5.6 Logo & brand asset placement

- Header: logo 40×40px, rounded-xl, bordered, white bg.
- Sidebar brand block: logo 40×40 + "V-Inventory" + subtitle "إدارة مخازن التوزيع".
- Footer: logo 20×20 + copyright "© 2026 AI Village".

---

## 6. Marketing messaging & copy

### 6.1 Headline options (AR)

- "V-Inventory — أسهل تطبيق مخزون على الإطلاق."
- "V-Inventory — مخزونك تحت السيطرة، أرباحك في أمان."
- "لا بيع بخسارة بعد اليوم."
- "كل قطعة. كل فاتورة. كل قرش. بدقة المليم."
- "من Excel إلى منصة احترافية — في يوم واحد."

### 6.2 Headline options (EN)

- "V-Inventory — The easiest inventory app ever."
- "V-Inventory — Your stock, your profit, under control."
- "Stop invisible losses before they happen."
- "Penny-precise finance for FMCG distributors."
- "From spreadsheets to enterprise inventory in one day."

### 6.3 Feature-to-benefit copy blocks

**Easiest inventory app ever (the core edge)**
- Feature: zero-training onboarding, Arabic-native RTL UI, barcode scan-to-add, mobile-first bottom nav, clean 12px-radius cards, 44px touch targets, lazy-loaded pages with skeletons.
- Benefit: "Run your whole warehouse from your phone on day one — no IT, no training, no manual. If you can use WhatsApp, you can run V-Inventory."

**Anti-Loss Guardrail**
- Feature: Blocks any sale priced below true net cost.
- Benefit: "Never sell at a loss again. The system stops the transaction and tells you exactly how much you'd lose per piece."

**Discount-Locked Returns**
- Feature: Refunds locked to the historical discounted rate.
- Benefit: "Returns no longer eat your margin. Every refund is calculated on what you actually received."

**FEFO & Expiry**
- Feature: First-Expired-First-Out batch rotation with 30/60/90-day alerts.
- Benefit: "Sell before it expires. Color-coded urgency so nothing rots on the shelf."

**Google Sheets & Drive**
- Feature: Live sync to Google Sheets + Drive backups.
- Benefit: "Your data lives in your own Google account. No lock-in. Back up with one click."

**Penny-Precise Finance**
- Feature: Cent-based arithmetic, WAC, pro-rata discounts.
- Benefit: "Numbers you can trust to the last fils — for invoices, returns, and P&L."

**Arabic-First**
- Feature: Native RTL Arabic UI with Western numerals.
- Benefit: "Built for Arab wholesalers, not translated for them."

### 6.4 Call-to-action (CTA) options

- "جرّب V-Inventory مجاناً" / "Start free trial"
- "احجز عرضاً توضيحياً" / "Book a demo"
- "تحدث مع فريق المبيعات" / "Talk to sales"
- "حمّل كتيب الميزات" / "Download feature sheet"

### 6.5 Tone of voice

- **Professional, confident, precise** — no hype, no buzzwords.
- **Arabic-native** — use proper commercial Arabic (تجارة، مخزون، مرتجع، هامش ربح).
- **Honest** — don't claim exact historical profit (not stored); don't overpromise live Google verification.
- **Loss-prevention framing** — lead with "stop losses" not "manage inventory."

---

## 7. Campaign channels & content plan

### 7.1 Channels

- **LinkedIn** (B2B): case studies, feature deep-dives, ROI calculators.
- **WhatsApp Business** (primary in Egypt/Arab market): demos, onboarding, support.
- **Facebook/Instagram:** short video demos, before/after (Excel → V-Inventory).
- **YouTube:** 2–3 min product walkthroughs, "how anti-loss works" explainer.
- **Email:** nurture sequence for trial signups.
- **Trade shows / exhibitions:** FMCG & distribution expos; live demo booth.
- **Referral:** owner-to-owner (wholesalers trust peers).

### 7.2 Content pillars

1. **Loss prevention stories** — "How X wholesaler stopped 12% margin leakage."
2. **Feature explainers** — 60s videos: Anti-Loss, FEFO, Discount-Locked Returns.
3. **Trust & security** — "Your data in your own Google account."
4. **Before/after** — Excel chaos → clean dashboard.
5. **Customer testimonials** — owner quotes (Arabic).

### 7.3 Suggested campaign calendar (4 weeks)

- **Week 1 — Awareness:** "Invisible losses" problem campaign; hero video; landing page.
- **Week 2 — Consideration:** Feature explainers (Anti-Loss, FEFO); comparison vs Excel/legacy.
- **Week 3 — Conversion:** Free trial + demo booking; case study; ROI calculator.
- **Week 4 — Retention/advocacy:** Onboarding tips, referral program, success stories.

---

## 8. Graphic design deliverables checklist

- [ ] Logo variants (color, white, black, icon-only) in SVG/PNG
- [ ] Brand guidelines PDF (this doc's visual section)
- [ ] Landing page (hero, features, pricing, CTA, testimonials)
- [ ] Social media kit (LinkedIn/FB/IG templates 1080×1080, 1200×628, 1080×1920)
- [ ] Product screenshots (dashboard, POS, inventory, audit, returns) at 1440/768/375
- [ ] Explainer video storyboard (anti-loss focus)
- [ ] Email templates (welcome, nurture, trial expiry)
- [ ] Pitch deck (10–12 slides)
- [ ] One-pager feature sheet (PDF)
- [ ] App store / listing assets (if applicable)
- [ ] Favicon & app icons (16/32/180/192/512)

### 8.1 Screenshot shot list (for marketing)

1. Dashboard (5 KPIs + period filter + donut + alerts)
2. Quick Sell POS (barcode scan + guardrail warning)
3. Inventory list (low stock badges + expiry colors)
4. Product detail with batches (FEFO)
5. Stock In (carton/piece + discounts)
6. Smart Returns (discount-locked refund preview)
7. Inventory Audit (book vs counted)
8. Movements log
9. Companies & delegates hub
10. Settings (Google Workspace connected status)
11. Profit & Loss summary
12. Mobile view (bottom nav) at 375px

---

## 9. Competitive positioning

| Dimension | V-Inventory | Generic ERPs | Excel/manual |
| Ease of use / setup time | ✅ Minutes, zero training | ❌ Months + IT | ⚠️ Immediate but fragile |
| Anti-loss sales block | ✅ Real-time | ❌ | ❌ |
| Discount-locked returns | ✅ | ❌ | ❌ |
| FEFO batch/expiry | ✅ Auto | ⚠️ Manual | ❌ |
| Penny-precise finance | ✅ Cents | ⚠️ Floats | ❌ |
| Arabic-first RTL | ✅ Native | ⚠️ Translated | N/A |
| Data ownership (Google) | ✅ Your account | ❌ Vendor DB | ✅ Local |
| Cost | SMB-friendly | Enterprise $$$ | Free but risky |
| Setup time | Hours | Months | Immediate but fragile |

---

## 10. Pricing & packaging (placeholder)

> Define with sales. Suggested tiers:

- **Starter:** single warehouse, 1 owner, core inventory + POS + invoices.
- **Pro:** multi-brand, batches/FEFO, audits, reorder alerts, exports.
- **Enterprise:** Google Workspace sync, Drive backups, multi-user RBAC, priority support, onboarding.

Add-ons: migration service, custom report templates, training sessions.

---

## 11. KPIs to track for the campaign

- Landing page conversion rate (visitor → trial/demo)
- Trial → paid conversion
- Demo booking rate
- Cost per lead (CPL) by channel
- Activation: first stock-in + first sale within 7 days
- Retention: weekly active owners
- NPS / referral rate
- Time-to-first-value

---

## 12. Legal & compliance notes for marketing

- Do not claim "exact historical profit" — historical cost is not stored on sales invoice items; dashboard deliberately avoids this claim.
- Do not claim "unconditional production sign-off" — live Google acceptance checks remain open per hardening report.
- Google Sheets scope is unverified (sensitive); Google may show a consent warning during owner's one-time integration flow — disclose in onboarding, not as a defect.
- SheetJS has outstanding read-path advisories; do not market "secure workbook parsing."
- Do not expose resource IDs as credentials; they are configuration.

---

## 13. Quick reference — brand tokens (copy-paste)

```
Brand:        #5148D8   (hover #433BBF, subtle #EEF0FF)
Background:   #F5F6FA
Surface:      #FFFFFF
Text:         #151D3B   (muted #69738D)
Border:       #DDE3F0
Success:      #159B62   (bg #EAF7EE)
Warning:      #D99A35   (bg #FDF6E9)
Error:        #DC5252   (bg #FDF0F0)
Radius:       8px controls / 12px surfaces
Font:         IBM Plex Sans Arabic, Cairo
Direction:    RTL (Arabic-first)
Digits:       Western 0-9 (tabular)
```

---

*Prepared for the V-Inventory marketing & design team. Update this document whenever features, branding or positioning change.*