# report-issue — the Report an issue dialog

A floating dialog (a centred dialog on desktop, a bottom sheet on phones) that
turns a person's description of a problem into a GitHub issue and a support
item. `<ReportIssue variant />` is the public API (`index.tsx`); it reads the
session with `useSession()` and calls the `reportIssue` server action.

## Files

- `index.tsx` — client wrapper: session, pathname, the action call.
- `dialog.tsx` — the dialog, submit state, Turnstile slot, cooldown, evidence row.
- `evidence.tsx` — attachments: `useEvidence`, `EvidenceRow` (files, voice note).
- `dictionary.ts` — ar + en strings (`ReportDict`).
- `sent-alert.tsx` — the confirmation after submit.

The pipeline lives outside the block: `src/lib/actions/report-issue.ts` (the
action), `src/lib/report/` (schema, hard filters, score, triage, GitHub adapter;
see its README), `src/lib/support/` (inbox, evidence, reply).

## What happens on submit

1. The dialog checks the intake floor from `src/lib/report/limits.ts` (lower for
   signed-in reporters), a 60 s cooldown after a submit, and, for an anonymous
   visitor with a site key, a Cloudflare Turnstile token.
2. Signed-in reporters' evidence is uploaded first (below); the report then
   carries `{kind, key, mime, size}` per file, never a URL.
3. `runReportPipeline` filters, scores and triages, then files or matches a
   GitHub issue. The repo is **public**, so the issue body only says
   `📎 N attachments (support inbox)`: no key, no URL.
4. Filed or matched, the report is mirrored into the support inbox
   (`SupportItem`, `door: REPORT`, `sourceRef: issue:<n>`) with the school
   resolved from the page host, the reporter's role and user id, and the
   attachments. Anonymous reports stay text-only.

## Attachments (signed-in users only)

Up to 5 files (images, a screen recording) plus one voice note of at most 2
minutes (`MAX_VOICE_SECONDS = 120`, recorded with `MediaRecorder`). Caps by
type: image 10 MB, audio 20 MB, video 100 MB. Each file goes straight to S3
through `POST /api/support/presign` at submit time (401 when signed out,
30 requests a minute). Keys are
`support/<schoolId|platform>/<yyyy-mm>/<uuid>.<ext>`: that prefix is private
(bucket policy `SupportEvidencePrivate`), no public URL is ever made, and the
engine reads files through short-lived signed links from `/api/support/inbox`.

## Replies

When the engine PATCHes an approved reply onto a REPORT item, the reporter gets
an in-app notification "رد على بلاغك" (`src/lib/support/reply.ts`). Never a
comment on the public GitHub issue.

Spec and decisions: databayt/hogwarts#563 #567 #569, epic databayt/kun#277.
