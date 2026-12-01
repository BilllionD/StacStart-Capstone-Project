# Design Review: Prime Inventory (Figma → Build)

**Reviewed:** Figma design `Untitled` › node 1:3 (an embedded Figma Make code layer, 1280×1080 dashboard) and the Figma Make project "Small Business Inventory Platform (Copy)".
**Against:** The product brief (sections 1–17), plus the request to add business-owner sign-up screens.

> Scope note: The Figma MCP returned a rendered screenshot of the dashboard and the *list* of Make source files (`App.tsx`, `logic.ts`, `demoData.ts`, `types.ts`). This environment can't open the file contents, so this review covers what is **visible**: the dashboard frame and the file structure. It doesn't cover Make code I haven't read.

---

## Verdict

The visual direction is strong. It follows the palette, the sidebar and card hierarchy are clean, and labelling the data as "Demo data" is the right instinct. The file is still **one desktop dashboard frame**. The brief asks for 9 screen groups, a mobile experience, and real business-rule behaviour. Several issues on the dashboard alone would mislead a shop owner about their own numbers. The build fixes these issues rather than copying them.

---

## Critical issues (fix before showing to evaluators)

| # | Issue | Why it matters | Fix in build |
|---|---|---|---|
| C1 | **The date filter contradicts the cards.** The filter says "Last 7 days", but the Fulfilled value card says "Last 30 days" and Order overview says "All-time". | Brief rule 14: dashboard figures must reconcile. A user can't tell what period they are looking at. | One date range drives every period-based figure. Snapshot figures (stock, open orders) are labelled "Right now". |
| C2 | **The money figure is truncated ("₦34,…").** | This is the only financial number on the page, and it gets cut off at the design's own target width. | Cards use compact formatting (₦34.5k) with the full value in a tooltip. The grid reflows to 3 columns at that width. |
| C3 | **"Low stock 3" mixes low and out-of-stock.** The list shows 2 low + 1 out. The Inventory badge also says 3. | The brief lists low-stock and out-of-stock as separate metrics. | They are separate definitions: *Low* means 0 < available ≤ threshold, and *Out* means available = 0. The definitions appear in Reports. |
| C4 | **"0 available" doesn't say why.** It could be 0 on hand, or fully reserved. | These need opposite actions: reorder, or fulfil pending orders. | The attention list shows "0 available · 2 reserved" when stock is held by orders. |
| C5 | **Dates don't agree.** The header says "Monday, 24 March", but activity is dated 24–26 Nov. | It reads as fake data and breaks trust in the demo. | All dates come from the real clock and seed data generated relative to "now". |
| C6 | **No mobile design.** | The brief says to design mobile intentionally and not shrink desktop. | The build has bottom nav, a More sheet, card lists in place of tables, bottom-sheet dialogs, and 44px touch targets. |
| C7 | **No auth, onboarding or owner sign-up.** | You asked for this explicitly, and it's Screen 1–2 of the brief. | Owner sign-up is a multi-step flow: account → business → verify (simulated code) → 6-step onboarding. Login, forgot password, reset password, and staff accept-invite are separate screens. |

## Major issues

- **M1 The Adjust stock quick action is missing.** The brief requires four quick actions, and the design has three.
- **M2 Recent activity only shows stock movements.** The brief also requires order created, confirmed and cancelled events. Every row uses the same box icon, and negative quantities are neutral black. The build uses a distinct icon per event type, with the sign carried by the text ("−2") as well as colour.
- **M3 Six summary cards have truncated subtitles** ("1 awaiting fulfil…", "Products need …"). Truncated helper text is worse than none. The build uses shorter copy and a reflowing grid.
- **M4 Order overview relies on colour alone.** It uses small coloured dots with the number placed above the label. That fails WCAG 1.4.1, and the scan order is inverted. The build uses label + count rows with a status badge, plus one proportional bar.
- **M5 The low-stock progress bar has no scale.** It isn't clear what 100% means. The build scales the bar against 2× threshold and labels the threshold.
- **M6 Secondary text contrast is too low.** `#737B8C` on white is about 4.4:1, which fails AA for the 10–11px captions used throughout. The build keeps the brief's colours for fills, uses `#5F6676` for small text, and sets text to at least 12px. Semantic colours get darker *text* variants (green `#0F7A4D`, amber `#8A5A0C`, red `#B93131`).
- **M7 The search hint shows "⌘K".** Most of the target users are on Windows or Android, so the build shows Ctrl K on Windows.

## Minor / polish

- The branding is duplicated: the "Prime INVENTORY" logo sits next to the "Prime Accessories" workspace card. The build keeps the product brand small and makes the business the hero.
- The alert icon in the header is a warning triangle with no label. The build uses a bell with a count and an accessible name.
- The "Viewing as Owner" switcher is good for demos but looks like a product feature. The build labels it as a demo control.
- "Fulfilled value" should read "Fulfilled order value" with a note that it is not revenue or profit (brief §8).

## What's good and kept

- The palette, the Inter typeface, generous spacing, cards for summaries and tables for records.
- Grouping inventory attention by severity, and status pills for low/out.
- Separating `logic.ts`, `types.ts` and `demoData.ts` in the Make project is the right architecture. The build extends it into a pure domain engine with tests.

---

## Business-rule coverage in the build (brief §7)

| Rule | How it's enforced |
|---|---|
| 1, 10 Available stock is never negative. Adjustments can't go below reserved. | The engine validates `onHand' ≥ reserved` before writing a movement. |
| 2, 3 Drafts don't reserve stock. Confirmed orders do. | Reserved stock is **derived** from confirmed order lines, never stored separately, so it can't drift. |
| 4, 5 Confirmation is all-or-nothing. | Every line is validated first, and nothing is written if any line fails. |
| 6 Race for the last unit | Commands run through one serialised queue against the latest state. The Demo panel fires two confirmations at once, and one is rejected. *Simulated: this is not real multi-user concurrency.* |
| 7, 8 Fulfil and cancel apply once | Status guards, plus idempotency keys per submission. |
| 9 Duplicate submissions | Each dialog carries an idempotency key, so a replayed key returns the original result with no new movement. |
| 11 Historical prices | Order lines snapshot the agreed price, product name and SKU. |
| 12 Archived products | They are soft-archived and stay readable in history and orders. |
| 13 Permissions | A configurable owner/staff permission matrix is checked **in the engine**, not only hidden in the UI. |
| 14 Reconciliation | All figures are derived from the movement ledger and orders. The Reports page shows a reconciliation check. |
