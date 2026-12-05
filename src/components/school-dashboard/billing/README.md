## Billing — SaaS subscription and payment management

### Overview

Production-ready billing system for managing school subscriptions with Stripe integration. Handles subscription lifecycle (upgrade, downgrade, cancel), payment methods, invoices, usage tracking, credit notes, and financial analytics with multi-tenant isolation.

### File Structure

- `actions.ts` — Server actions (subscriptions, payments, invoices, usage, preferences)
- `validation.ts` — Zod schemas for all billing inputs
- `config.ts` — Currency, thresholds, retry config, feature flags
- `types.ts` — TypeScript type definitions
- `adapters.ts` — Data adapters and transformers
- `content.tsx` — Server component (main entry)
- `dashboard.tsx` — Dashboard UI component
- `billing-dashboard.tsx` — Alternative dashboard layout
- `billing-page.tsx` — Billing page component
- `invoice-history.tsx` — Invoice list with filtering
- `resource-usage.tsx` — Usage tracking with progress bars
- `*-demo.tsx` — Demo components (payment card, invoice history, subscription management, billing settings, usage pricing, trial expiry, upcoming charges)

### Status

**Completion:** ~85% | **Blockers:** Email notifications (Resend pending), PDF invoice generation, advanced analytics charts

> **2026-07-19 corrections:** the file list above is stale — the block is now `actions.ts`, `billing-dashboard.tsx`, `config.ts`, `content.tsx`, `invoice-history.tsx`, `types.ts`, `validation.ts` (no `*-demo.tsx`, `dashboard.tsx`, `billing-page.tsx`, `resource-usage.tsx`, or `adapters.ts` exist). Stripe subscription lifecycle is confirmed real. Read actions (`getSubscriptionDetails`/`getInvoices`/`getBillingHistory`/`getPaymentMethods`/`getBillingStats`/`getBillingPreferences`/`updateUsageMetrics`) were tenant-only — **role-gated via `canManageBilling` as of 2026-07-19** (`openCustomerPortal` in school/billing also verifies the Stripe customer belongs to the caller's school). `invoice-history.tsx`/`billing-dashboard.tsx` still hardcode English strings + raw status enums.

### Contract invoices — manual-transfer lane (#565)

- `transfer-invoices.tsx` (client) — the school's contract invoices (bank transfer / Bankak): status, due date, invoice PDF, "upload transfer proof" per open invoice, official receipt PDFs. Rendered above the dashboard by `content.tsx` when the school has any.
- `actions.ts` — `getTransferInvoices()` (admin/finance; unissued drafts are never shown) and `submitTransferProof()` (own school only, open transfer invoice, one pending proof at a time, amount <= outstanding). The proof lands as a pending `Receipt`; the operator confirms it in saas-dashboard/billing.
- `getInvoices()` is now the Stripe-shaped history only (`method: "stripe"`); the transfer lane has its own section. `canManageBilling` moved to `@/lib/billing/access` (shared with the PDF routes).
- Strings: `schoolConsole.billing.transfer` (ar + en). The stale "first 100 students free" copy was removed from `school-billing.json` and the SDK plan sample.
