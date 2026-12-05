# report-issue — issues

## Done 2026-12-05

- [x] Every filed or matched report mirrors into the support inbox
      (`SupportItem`, door REPORT) — 24b74f1ce, databayt/hogwarts#563.
- [x] Evidence for signed-in reporters: images, screen recording, voice note
      (≤ 2 min) through `/api/support/presign` into the private `support/`
      prefix; the public GitHub issue says only "📎 N attachments" —
      be32fa80f, databayt/hogwarts#567. Test:
      `src/tests/lib/support-evidence.test.ts`.
- [x] The reporter's user id is stored, and an approved reply arrives as an
      in-app notification "رد على بلاغك" — 3d4c7fddb, databayt/hogwarts#569.

## Open

- [ ] Two tests in `src/tests/lib/report/score.test.ts` are stale since
      d8d1c4b72 moved the intake floor to `src/lib/report/limits.ts` — update
      them to read the limits instead of a literal 30.
- [ ] No S3 lifecycle rule for abandoned uploads: a file uploaded at submit
      whose report then fails stays under `support/` forever.
- [ ] The report page URL is not stored on the `SupportItem`, so the reply
      notification has no link back to the page.
