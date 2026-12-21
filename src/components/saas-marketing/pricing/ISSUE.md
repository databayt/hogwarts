# Pricing — Production Readiness Tracker

**Status:** IN PROGRESS
**Completion:** 70%
**Last Updated:** 2026-11-08

---

## MVP Checklist

- [x] Public pricing page with plan cards
- [x] Billing frequency toggle (monthly/annual)
- [x] Feature comparison table
- [x] Per-student pricing model (2026-08-05): Free $0 ≤100 students / Pro $1.50/student/mo (min $30) / Enterprise $1.00/student/mo custom — competitor-grounded (category norm $2–$15/student/mo), tiers renamed Free/Pro/Enterprise, stable `id: PlanId` decouples CTA branching from localized titles (fixes silent /ar breakage)
- [x] Per-student cost calculator (`calculator.tsx`) with slider + yearly toggle
- [x] Per-student SAR model (2026-10-10): 24 SAR/student/yr beyond a free 100 (rationale: 6,000 SAR ÷ 250), payment plan since replaced (see 2026-11-29), live multi-currency (SAR/USD/SDG/EGP) calculator; monthly/yearly toggle + Stripe CTAs removed from the page
- [x] Pricing reset (2026-11-08, kun D-20261108-pricing-one-month-trial): every student bills from the first (`FREE_STUDENTS = 0`, 24 SAR = $6.40/yr), one free month for every new school (`TRIAL_MONTHS = 1`) replacing the 3-/6-month pilot offers; the Free card is now the free month; "ROI Guaranteed", the 99.9% SLA lines, "Advanced analytics" and the Stripe/Visa/Mada badges came off the page (no checkout is wired — schools pay by bank transfer); chatbot prompt, FAQ, help pages and outreach emails 1/4/5 follow. Sudan: USD price paid in SDG at the bank rate on the day (Bankak).
- [x] 2026-11-17 (kun D-20261117-pricing-proportional-sar): 24 SAR per student at every size confirmed (6,000 ÷ 250, the agreed anchor; graduated 24/16/14 tiers tried and dropped the same day — "24 per student along the way"). Copy now all-in with no VAT, riyals for KSA / Bankak SDG for Sudan, instalments ending with the school year (schedule replaced 2026-11-29), live-class fair use 100/200/400 h a month.
- [x] 2026-11-29 (founder decision): minimum annual charge of 6,000 SAR covering up to 250 students (`MIN_ANNUAL_SAR`, `MINIMUM_STUDENTS`; `annualPriceSAR = max(6,000, students × 24)`, so Al-Ibda's 48 students = 6,000 SAR); payment is 4 equal instalments of 25% (4 consecutive month-end payments, see the next line) — `INSTALMENT_SHARE = 0.25`, `INSTALMENT_COUNT = 4`; `SIGNING_SHARE`/`INSTALMENT_MONTHS` removed. Calculator, FAQs, chatbot prompt, dictionaries, docs (en + ar) and outreach email 4 follow.
- [x] 2026-11-29 (founder decision, amends the line above): instalments become 4 consecutive month-end payments, each due on the last day of the month — the first at the end of the month billing starts (free period ends, or the contract starts if none), then the next three month-ends; the contract still runs to the end of the school year. Al-Ibda: contract from 1 Nov 2026, payments 30 Nov, 31 Dec, 31 Jan, 28 Feb.
- [x] 2026-12-21 (founder decision, kun D-20261221-pricing-no-minimum, #663): no minimum charge. `annualPriceSAR = students × 24`, from the first student; `MIN_ANNUAL_SAR`, `MINIMUM_STUDENTS`, `quote().minimum` and `minimumApplies` are removed. Instalments unchanged. Contracts already written keep their stored total.
- [ ] Trial enforcement: `trialEndsAt` is still never set, so the free month is tracked by hand in the CRM
- [x] Concise equal cards (2026-10-15): identical header rows, Free / Free-plus / Pro-plus lists, footer pinned at the same spot; header copy restored to "ROI Guaranteed · Simple. Transparent."; Monthly / Yearly toggle back (display only, one rate); third plan shown as Ultra
- [ ] Re-wire checkout for the annual SAR contract (new Stripe price ids or invoice flow) — the page currently routes to onboarding / sales
- [x] CTA dead-ends fixed: anonymous cards → `/onboarding` (was nonexistent `/starter/dashboard/billing` → 404), Enterprise + unavailable-Stripe states → `contactHref` mailto (enterprise band's dead `/docs/community/support` link too)
- [x] School-product dictionary copy EN+AR (template "Advanced animations / SEO optimization / One Project / Strategic Partner" junk removed; 6 real FAQs)
- [x] Stripe Checkout Session creation for free-to-paid upgrade
- [x] Stripe Customer Portal for existing subscribers
- [x] Database fields on User (stripeSubscriptionId, stripeCustomerId, stripePriceId, stripeCurrentPeriodEnd)
- [x] School-level Subscription and Invoice models
- [x] Webhook handler for checkout.session.completed and invoice.payment_succeeded
- [x] Role-gated upgrade/manage buttons (ADMIN/DEVELOPER)
- [x] Admin billing page listing Subscription and Invoice by schoolId
- [ ] Fill env price IDs from Stripe Dashboard
- [ ] Configure STRIPE_WEBHOOK_SECRET for production
- [ ] Set NEXT_PUBLIC_APP_URL for production
- [ ] End-to-end manual test: visitor -> login -> upgrade -> portal manage
- [ ] Stripe CLI local webhook testing verified

## Known Issues

### P0 -- Critical

None

### P1 -- High

- Stripe env vars not configured for production deployment — AND the flat-fee Stripe prices they'd point at no longer match the per-student model; billing internals need per-student (quantity/metered) Stripe prices. See the "Billing internals" follow-up issue.
- Central DB client usage needs audit for consistency (some files may import non-existent `prisma` from `@/lib/db`)

### P2 -- Medium

- Operator MRR (`saas-dashboard/billing/config.ts` PLAN_PRICING $99/$299/$999) measures fictional prices — reconcile with the per-student model
- Arabic pricing copy is a draft register — needs Abdout's native pass before ship
- No trial/grace period banners implemented
- Per-plan quota checks (maxStudents) not enforced
- Promotional code support not implemented

## Enhancements (Post-MVP)

- [ ] Move subscription ownership from User to School for org-level billing
- [ ] Trials and grace periods with banners and lockouts
- [ ] Per-plan quota enforcement via middleware and UI messaging
- [ ] Admin billing page under platform dashboard with invoice history
- [ ] A/B testing for pricing tiers

---

**Last Review:** 2026-03-19
