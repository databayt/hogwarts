# Deployment

> **Current state (2026-08-28): hogwarts runs on the FREE Vercel account as a temporary bridge.**
> The Pro team is soft-blocked on an unpaid invoice. This document is how to deploy today, and how
> to move back to Pro when the invoice clears. It is written to be deleted once that happens.

## Why we are here

On **2026-08-22 05:28Z** the Vercel Pro team `osman-abdouts-projects` was soft-blocked for an unpaid
invoice (Mada/Al Rajhi cards are declined by Vercel billing). Every hostname began serving
**HTTP 402 `DEPLOYMENT_DISABLED`**. The last healthy production deploy was 04:12Z the same day —
about an hour before the block.

hogwarts was the only databayt product still on that team; kun, mkan, marketing, codebase and twenty
had already moved to the free `databayt` account. It is now there too.

|                 |                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------- |
| Account         | `databayt` (Hobby) — `team_BrPSqGS4wSpLors2B9jYAAFs`                                            |
| Project         | `hogwarts` — `prj_KEuI2aVzMHIeBkjVcpK7KQvWGIJe`                                                 |
| Live hosts      | `ed.databayt.org`, `demo.databayt.org`, `balqalam.com`, `www.balqalam.com`, `demo.balqalam.com` |
| Git auto-deploy | **Disconnected on purpose** — see below                                                         |
| Crons           | **All 31 disabled** — see below                                                                 |

> The Hobby plan's terms are non-commercial. This is a knowing, temporary exception; settle the
> invoice and move back.

## Deploying

```bash
./scripts/deploy-hobby.sh
```

That is the whole command. It builds locally, fixes up the output, and uploads. **`git push` does
not deploy** — the project's Git connection was deliberately removed.

### Why it is not just `git push`

Three separate platform limits block the normal path. Each first presented as something other than
its cause, so they are recorded here rather than rediscovered.

**1. Vercel cannot build this app on a Hobby build machine.**
Hobby gets 2 cores. A cold build of ~420 routes was killed at the 45-minute cap having printed
nothing since `Creating an optimized production build` — no error, no out-of-memory message. Pro
built the identical tree in **2.6 minutes**, but only with a warm cache, and a new project has none.
Commit `201a1f5f7` already recorded that cold builds of this app do not finish, which is what
`keep-cache-warm.yml` existed to avoid.

So we build locally instead — 10 cores, about a minute — and ship the output. Git auto-deploy is
disconnected so a push cannot silently start another doomed 45-minute build or replace a working
deployment with a failed one.

**2. `Too many requests — more than 5000` on upload.**
This is a **files-per-24-hours** cap on the free plan, not the 100 MB size cap it looks like. The
deploy uploads 14,452 files. `--archive=tgz` sends a single tarball instead, and the size never
mattered.

**3. `Maximum number of routes exceeded. Max is 2048, received 2211`.**
551 of those are Next 16 client segment-prefetch rewrites (`.segment`). They are a prefetch
optimisation, not functionality, and Next 16.3 exposes no config flag to stop emitting them. The
script strips them, landing at 1,657, and the app works. Vercel's own cloud builder does not appear
to emit them, which is why this never surfaced on Pro.

### Prisma

`prisma/schema.prisma` declares `binaryTargets = ["native", "rhel-openssl-3.0.x"]` because we now
build on macOS and run on Amazon Linux. Without the rhel engine every query fails at runtime. This
line is harmless on Pro — leave it.

### `prebuild` does not run on the Hobby lane

`scripts/deploy-hobby.sh` calls `vercel build`, which runs the framework command (`next build`)
directly — not `pnpm build` — so the npm `prebuild` hook and with it `prisma/seeds/ensure-demo.ts`
**never run on a Hobby deploy**. Nothing has re-asserted the demo since 2026-08-27. That is why
`Period.isBreak` stayed false on every demo period after the column landed (`seedPeriods` would
have set it) until `pnpm db:seed:single conference` repaired it by hand on 2026-08-29. If the demo
looks stale, run `tsx prisma/seeds/ensure-demo.ts` from the repo root against the prod `.env`.

## Crons are off

`vercel.json` has `"crons": []`. This is **not** optional: the Hobby plan allows daily-only schedules
and rejects the entire deployment if it sees a sub-daily one, and 17 of our 31 jobs run every 15–30
minutes. The original array is preserved verbatim in **`vercel.crons.full.json`**.

> ### Before re-enabling `process-email-notifications`, read this
>
> There are **19,996 unsent notification emails** queued, the oldest from 2026-04-13, addressed to
> roughly **5,500 real recipients** (12,109 of them at qdwa, a live school). `emailSent` is true on
> **zero** rows — this job has never once run successfully — and `notification_preferences` is
> empty, so `checkEmailPreference()` defaults to send for everybody.
>
> Switching it on as-is sends about **9,600 months-old emails per day** into a live school for two
> days. That is unrecoverable once sent and a Resend-reputation event.
>
> Gate it first: suppress the backlog with an explicit age-bounded statement, then verify the
> remaining queue is small, then enable. Better still, add the age cutoff inside
> `processPendingEmailNotifications()` so this cannot recur.
>
> **Done 2026-09-05:** `processPendingEmailNotifications()` now carries an age gate
> (`EMAIL_QUEUE_MAX_AGE_DAYS = 3` in `email-service.ts`). Every run first marks rows older than the
> gate `emailSent: true` with `emailError: "Expired: …"`, then drains only recent rows. The first
> live run therefore retires the whole backlog above without sending it. From that run on, queued
> notification email reaches real recipients — the bridge below enables it knowingly.

### The four admission / finance jobs run on GitHub Actions too

`.github/workflows/admission-crons.yml` pings `fee-due` (daily 08:00), `fee-overdue` (daily 09:00),
`process-email-notifications` (`*/15`) and `process-document-jobs` (`*/30`) the same way. Without
them the student-intake pipeline stops after enrollment: no instalment reminders, no offer-expiry
reminders or `EXPIRED` flips, no OVERDUE detection or late fees, no unplaced-student alerts, and every
notification written with `delivery: "queue"` (every bulk-import notice) sits unsent forever. It alerts
on databayt/hogwarts#314 and uses the same `CRON_SECRET` repo secret.

**Delete that workflow too when you restore the cron array**, or the four jobs fire twice.

### The three conference jobs run as Cloudflare cron triggers

`live-class-reminders` (`*/15`), `end-stale-live-classes` (`*/30`) and `expire-live-recordings`
(daily) are Worker cron triggers in `cf/crons.json` since 2026-10-17. Their GitHub Actions bridge
(`conference-crons.yml`) is deleted: it pinged `ed.databayt.org`, which 301s, so they had silently
not run since the cutover. `live-class-reminders` is the only caller of `materializeOnlineSchools()`,
so with it off a school that teaches online materializes **zero** sessions.

## Lesson drafts (switched off by default)

The «اقترح اختباراً وواجباً» feature (`src/components/lesson-draft/`) drafts a quick check and a
homework from a class's textbook lesson, on a teacher's request. It reuses the chatbot's Claude
key and is inert unless switched on:

| Env | Default | Meaning |
| --- | --- | --- |
| `LESSON_DRAFT_ENABLED` | unset (off) | `1` turns the feature on. Also needs `CHATBOT_ANTHROPIC_API_KEY`. |
| `LESSON_DRAFT_CAP_USD` | `10` | Monthly spend cap for the lane (AIUsageLog, jobType `lesson-draft`). |
| `LESSON_DRAFT_DAILY_USD` | `1` | Daily spend cap for the lane. |
| `LESSON_DRAFT_TEACHER_DAILY` | `10` | Runs per teacher per day. |

Run the eval (`scripts/lesson-draft/eval.ts`, about $0.02) before setting `LESSON_DRAFT_ENABLED=1`
on production. Never use the plain `ANTHROPIC_API_KEY`.

## Moving back to the paid account

1. Restore the cron array: copy `vercel.crons.full.json`'s `crons` back into `vercel.json`,
   and delete `.github/workflows/admission-crons.yml`
   (see above).
2. Move the five hostnames from the Hobby project to the Pro one.
3. Redeploy from git on Pro. Its warm cache builds this in ~2.6 minutes.

Nothing else needs undoing. No application code was changed for the bridge — the only additions are
`scripts/deploy-hobby.sh`, the Prisma `binaryTargets` line, and this file. `public/`, `.vercelignore`,
`next.config.ts`, `src/proxy.ts` and `src/lib/root-domain.ts` were never touched.

## Notes that cost time to learn

- **Domains claimed themselves.** All five hostnames were taken from the blocked Pro project by
  `_vercel` TXT verification, with no access to that account and no dashboard work. `databayt.org`
  is on Vercel nameservers in the free account; `balqalam.com` is on Cloudflare and its records were
  added there. Cloudflare records must stay **grey-clouded** — the orange-cloud proxy blocks Vercel
  certificate issuance.
- **`SUPPORT_INBOX_TOKEN`** (runtime secret, set once; never written to a file) gates
  `/api/support/inbox` — the engine Mac pulls and updates support items with
  `Authorization: Bearer <token>`. Unset means the route answers 503. Read trimmed.
- **`SUPPORT_LIVE_KB`** (runtime flag, ships dark): `=1` makes LIVE SupportEntry rows (written by the engine Mac after the scrub) reach the bot with no deploy.
- **`CHATBOT_TOOLS`** (runtime flag, default on): `=0` turns the chatbot's lookup tools (`search_kb`, `find_route`, `search_code`, `open_case`) off with no deploy. Tools also need a Groq model on the allow-list in `src/components/chatbot/tools.ts`.
- **`SUPPORT_WA_GROUPS`** (comma-separated WhatsApp group JIDs) names the support groups whose
  inbound messages feed the support inbox. Unset means no WhatsApp message is recorded: a school's
  own WhatsApp carries parents' traffic, which never leaves the school.
- **`hogwarts.databayt.org` is taken** by the `twenty` CRM project. Do not use it.
- **Vercel stores a trailing newline in env values.** Eight production values carried one, including
  `AUTH_SECRET` and `DATABASE_URL`. Trim on the way in — this previously broke kun (PR #97). Because
  `AUTH_SECRET` was trimmed, its value changed and all pre-existing sessions were invalidated.
- **`vercel link` and `vercel env pull` write `.env.local`**, which this project forbids. Delete it
  after either command; `deploy-hobby.sh` already does.
- **`vercel deploy` ships the working tree, not `HEAD`.** Commit before deploying.
- **Hobby quotas are pooled per account, not per project.** Exceeding them pauses everything for 30
  days with no pay-as-you-go escape — and that same pool serves `kun.databayt.org`, `www.mkan.sd`
  and `databayt.org`. Builds are also one-at-a-time account-wide, so a hogwarts build blocks the
  other projects' deploys. Worth a glance at the usage page while we are here.
- **There is no `robots.txt`.** All ~420 routes across every tenant subdomain are crawlable, which is
  the cheapest way to burn the shared quota if this arrangement lasts.

## Cloudflare Containers — where balqalam.com runs

> Live since 2026-09-07: balqalam.com runs on Cloudflare (Abdout has a card for it). Three client
> schools are about to be onboarded on `*.balqalam.com` subdomains, which is why wildcard routing is
> part of this lane. The Worker path was measured and rejected first — see the section below.
>
> **2026-09-07 08:17Z: every Vercel hostname (balqalam.com, www, demo, ed.databayt.org,
> demo.databayt.org) answers 402 `DEPLOYMENT_DISABLED` — the free account has now been disabled the
> way the Pro team was on 2026-08-22. The site is down; this lane is the recovery, not an experiment.**

### Status

- **LIVE since 2026-09-07 14:45Z.** Apex, `www` and `*.balqalam.com` are Proxied; the Worker routes
  serve them from the container. Verified: apex marketing page, demo Administrator login on
  `demo.balqalam.com`, dashboard/students/attendance, `/api/health` database check passing.
  New school subdomains need no DNS work — the proxied `*` record covers them.
- **Crons working** (see below) — 15 triggers driving 24 jobs, verified firing once each.
- **Open — move the zone to Pro ($20/mo):** Cloudflare answers UAE/Sudan resolvers with
  `188.114.96.x/97.x` for this free zone and Abdout's ISP resets TCP to those exact addresses (any
  site, ports 80 and 443). Visitors on 1.1.1.1 get `104.21.x/172.67.x` and are fine. This also
  breaks `wrangler tail` from that network. Do it before onboarding schools in the region.
- **Email FIXED 2026-09-07.** The Resend account had **no API keys at all** — that, not an expired
  key, is why mail had been failing. A new key (`hogwarts-cloudflare-2026-09`, full access) was
  created and set as the Worker secret `RESEND_API_KEY`; a real test send from
  `noreply@databayt.org` was accepted. `databayt.org` is Verified in Resend.
  **The key is NOT on Vercel** (that account rejects writes now), so it lives in the macOS Keychain:
  `security find-generic-password -s RESEND_API_KEY -w`. A future `scripts/cf-secrets.sh` run from a
  pulled Vercel env simply omits it and leaves the Worker secret intact — but never re-add a stale
  key to Vercel, or a bulk push would overwrite the good one.
- **Open — `/api/health` memory heuristic** divides heapUsed by heapTotal (currently allocated,
  ~220 MB) instead of the limit, so it reports warn/fail while RSS is ~330 MB of 4 GiB. Cosmetic.
- Vercel leftovers in the zone (`_vercel` TXT, `_acme-challenge` NS) are inert and can stay.
- The whole free Vercel account is 402-disabled — `kun.databayt.org` and `mkan.sd` are down too.
### Shape

| | |
| --- | --- |
| Worker | `hogwarts` (`cf/worker.js`) — forwards every request to one container, Host header intact. Since 2026-09-13 it also serves `/_next/static`, `/_next/image`, `/fonts` and the PWA icons from Cloudflare's cache (below) |
| Container | `HogwartsContainer`, custom 1 vCPU / 3 GiB / 6 GB disk (was `standard-1`, ½ vCPU / 4 GiB, until 2026-10-25), `max_instances: 1`, `sleepAfter: 24h` |
| Image | `Dockerfile`: `node:22-bookworm-slim` + prebuilt Next standalone, COPY-only, linux/amd64 |
| Code | pinned with `CF_SOURCE=bb675c5af` (what balqalam.com ran on Vercel) for a like-for-like cutover |
| Database | the same prod Neon (`ep-little-credit`, pooled) that Vercel uses — both hosts serve one DB |
| Env | prod values verbatim: 110 config vars baked as `env.json`, 25 secrets on the Worker → container env |
| Crons | none in the Worker; the GitHub Actions jobs keep running and reach the container after cutover |
| Cost | Workers Paid $5/mo + one always-on 3 GiB container ≈ $20/mo memory + ≈ $1 disk + CPU on active use only. Memory and disk bill on what is provisioned, so the custom size costs less than standard-1 and doubles the CPU ceiling |

### Commands

```bash
vercel env pull /tmp/prod.env --environment=production --scope databayt && rm -f .env.local

# build (standalone, no prebuild), local docker smoke on :3300, deploy — or one at a time
CF_SOURCE=bb675c5af CF_OVERLAY="package.json pnpm-lock.yaml next.config.ts prisma/schema.prisma \
  Dockerfile .dockerignore cf wrangler.jsonc src/lib/platform-notification.ts" \
  scripts/deploy-cloudflare.sh /tmp/prod.env build
SMOKE_DATABASE_URL="<neon branch url>" scripts/deploy-cloudflare.sh /tmp/prod.env smoke
scripts/cf-secrets.sh /tmp/prod.env            # 25 secrets → Worker (once, and on rotation)
scripts/deploy-cloudflare.sh /tmp/prod.env deploy   # wrangler builds + pushes the image
```

Secrets reach the container at its next start; after `cf-secrets.sh` redeploy or let the instance
cycle. `CF_OVERLAY` exists because HEAD does not build clean (below) and because the pinned commit
predates the lane's files.

### Shipping a new release

`main` builds from a clean checkout again (the missing `platform-notification` module, its three
`NotificationType` values and their migration were committed on 2026-09-07), so a release is two
commands with no overlay and no pin:

```bash
vercel env pull /tmp/prod.env --environment=production --scope databayt && rm -f .env.local
scripts/deploy-cloudflare.sh /tmp/prod.env build     # ~12 min: clean export of HEAD, install, next build
scripts/deploy-cloudflare.sh /tmp/prod.env deploy    # wrangler builds + pushes the image, swaps the container
```

- **Optional gate before deploying:** `SMOKE_DATABASE_URL="<neon branch url>" scripts/deploy-cloudflare.sh
  /tmp/prod.env smoke` runs the image locally on :3300 against a branch DB and curls the key routes.
- **Pin instead of HEAD** with `CF_SOURCE=<ref>`; `CF_OVERLAY="a b"` copies working-tree files over
  the export. Neither is needed for an ordinary release any more.
- **Schema changes** are not applied by the deploy. This repo's migration history is empty by
  design — apply DDL out-of-band against Neon (branch first) *before* shipping code that needs it,
  exactly as on Vercel.
- **Rollback:** `pnpm exec wrangler rollback` (or `wrangler deployments list` → `rollback <id>`).
  The previous image stays in Cloudflare's registry, so it is a swap, not a rebuild.
- **Secrets** only change on rotation: `scripts/cf-secrets.sh /tmp/prod.env`, then deploy again —
  a container reads `envVars` at start.
- The build needs Docker running (colima) and the `buildx` plugin.
- **Check the edge cache after a deploy.** Run `curl -sI https://kingfahd.balqalam.com/_next/static/chunks/<any-chunk>.js`
  twice: `x-edge-cache: miss`, then `hit`. `bypass` on every static file means the container still
  compressed the response despite `accept-encoding: identity`; set `compress: false` for the container
  build (`CF_CONTAINER`).

### Edge cache (2026-09-13)

A container fetch is not a CDN fetch, so nothing was cached at the edge until `cf/worker.js` did it
itself: every hashed chunk, font and optimised image went to the one container, about 0.5 s apiece
from Europe, 70 files on a cold dashboard. The Worker now answers these paths from `caches.default`:

| Path | Origin cache policy |
| --- | --- |
| `/_next/static/*` | build-hashed, immutable for a year |
| `/_next/image` | 30 days, must-revalidate; keyed by the format the browser accepts (avif, webp or original), because the Cache API ignores `Vary` |
| `/fonts/*` | immutable (next.config headers) |
| `/icon-*.png`, `/apple-touch-icon.png`, `/favicon.ico` | a day (next.config headers) |

- A response is stored only when the origin says `public` with a real `max-age`, sets no cookie and
  carries no `content-encoding`. The service worker (`max-age=0`) and anything with a session never qualify.
- Entries are keyed under the apex host, so every tenant shares one copy of a build.
- The container is asked for identity encoding. The edge stores one uncompressed representation, and
  Cloudflare compresses JS, CSS and fonts for each visitor on the way out.
- Every response on these paths carries `x-edge-cache: hit | miss | bypass`.

### Crons

**Working since 2026-09-08.** `wrangler.jsonc` registers **15 UTC cron triggers**; the Worker's
`scheduled()` maps the expression that fired back to its `/api/cron/*` routes through
`cf/crons.json` and calls them inside the container with the `CRON_SECRET` bearer. The **7 jobs on
`.github/workflows/*-crons.yml`** are excluded so nothing fires twice — regenerate `cf/crons.json`
from `vercel.crons.full.json` minus that set if the table changes. Verified at the 09:30 boundary:
8 distinct jobs, each exactly once.

Two things cost hours here; both are written down so nobody repeats them:

- **New cron triggers took ~19 hours to start firing.** They were registered, listed by the API and
  shown in the dashboard with next-run times the whole time, while Cloudflare delivered nothing —
  three boundaries and a deliberate `* * * * *` probe all produced zero `eventType: scheduled`
  events. Then they simply began working. A standalone cron Worker was built as a workaround and
  deleted once the real triggers fired. **Do not conclude cron triggers are broken on day one.**
- **Omitting `"triggers"` from `wrangler.jsonc` does not remove existing schedules.** A deploy
  without the key left all 16 in place. Set the array explicitly to change it.

Cron runs are visible in the Workers logs (observability is on). `wrangler tail` does not work from
Abdout's network — use the telemetry API and filter `$metadata.service`, checking
`$workers.eventType` for `scheduled`.
### Cutover (staged, each step reversible by toggling the cloud icon back)

`scripts/cf-cutover.sh list | on <host> | off <host> | wildcard` drives it through the API once the
token has DNS:Edit; the dashboard cloud icon does the same by hand.

1. Uncomment `routes` in `wrangler.jsonc` (`balqalam.com/*`, `*.balqalam.com/*`) and deploy.
2. `demo.balqalam.com`: set the existing CNAME to **proxied** (orange). Keep the Vercel target —
   the Worker route captures the request before origin matters. Verify login + dashboard + cookie
   `Domain=.balqalam.com`.
3. `balqalam.com` and `www`: same toggle.
4. Add one **proxied** `*` CNAME → `balqalam.com` so new school subdomains resolve without DNS work.
5. Rollback: grey-cloud the record; Vercel serves again within DNS TTL (while it is serving at all).
   Vercel's cert renewal for a hostname fails while it is orange-clouded; grey-clouding restores it.
6. Secrets are read when a container starts: after `scripts/cf-secrets.sh`, deploy again so the
   instance restarts with the new values.

Needs an API token with **Zone DNS:Edit + Workers Routes:Edit** on balqalam.com (the current one
cannot read the zone's records), or the toggles done by hand in the dashboard.

### Known edges

- `src/components/saas-dashboard/domains/actions.ts` (school custom domains) is Vercel-bound via
  `VERCEL_CNAME_TARGET`. Irrelevant for schools on `*.balqalam.com`; custom domains later need
  Cloudflare for SaaS.
- `ed.databayt.org` / `demo.databayt.org` stay on Vercel (that zone's DNS is on Vercel).
- WebSockets (`server.js`, geofence) were never on Vercel either; parity, not a regression. The
  dashboard's console shows the same `ws://localhost:3001` socket.io failures and `/_vercel/insights`
  404s it showed on Vercel (`NEXT_PUBLIC_SOCKET_URL` is localhost in prod). Noise, not breakage. The `/_vercel/insights` 404s
  are gone: Vercel Analytics and Speed Insights were removed from the app on 2026-09-13, though both
  packages are still listed in `package.json`.
- Prisma runs its normal engine (`debian-openssl-3.0.x`, generated at build); the driver-adapter
  code in `src/lib/db.ts` stays inert unless `DB_ADAPTER=pg`.

## Cloudflare Workers pilot (rejected) — the measurement that led here

> Started 2026-09-07. The question was whether Cloudflare can replace Vercel + Neon. It was measured
> on the exact commit balqalam.com runs (`bb675c5af`, deployed 2026-09-02), beside the Vercel
> deployment, not instead of it. **Verdict: hogwarts does not fit a Cloudflare Worker.** The build
> works end to end; the bundle is 3.4× the platform ceiling. Nothing in the Vercel lane changed.

### The measurement

| | |
| --- | --- |
| Worker script (wrangler dry run) | **172 MB raw · 31.6 MB gzipped** |
| Ceiling | 3 MiB gzipped free · **10 MiB gzipped paid** |
| Compiled server chunks (app + vendor code Turbopack folded in, not attributed further) | ~85 MB raw — 491 pages, 215 route handlers |
| Next runtime | 16 MB raw |
| Docs stack (shiki + langs + themes + prettier + compiled MDX source chunk) | ~33 MB raw |
| Prisma (Wasm engine, shipped as a separate module) | 2.2 MB raw · 0.8 MB gzipped |

Even with the docs stack removed the script is ~100 MB raw (≈19 MB gzipped), still twice the paid
ceiling. The server chunks alone are over it. This is a property of the app's surface area, not of any
one dependency.

### What was proven on the way (all reusable)

- `next build` + OpenNext produce a working Worker bundle for this app, including `proxy.ts` (Node
  middleware, supported since `@opennextjs/cloudflare` 1.20.3 → needs Next ≥16.3.3, hence the bump).
- Prisma builds for workerd: `@prisma/adapter-pg` with `maxUses: 1` behind `DB_ADAPTER=pg`; the same
  `src/lib/db.ts` returns identical rows with and without the adapter **on Node** against local
  Postgres. Runtime on workerd itself is unproven — nothing was deployed.
- Two Turbopack traps and their fixes are in `next.config.ts`: the adapter must resolve to a stub in
  browser bundles, and `pg-cloudflare` must be force-included in output tracing (its default export
  condition is an empty stub).
- vinext (Cloudflare's recommended path) is not an option: `npx vinext check` flags next-auth as
  unsupported and requires `"type": "module"`.

### Options if Cloudflare is still the goal

1. **Cloudflare Containers** — run the standalone `next start` server in a container behind a
   Worker. No size ceiling, no adapter, Prisma's normal engine, crons via Worker cron triggers.
   Needs the $5/mo Workers Paid plan; an always-on `basic` instance (¼ vCPU, 1 GiB) is roughly
   $20/mo at list price, `standard-1` (½ vCPU, 4 GiB) roughly $50/mo. Cold starts if scaled to zero.
   This is the drop-in path and the one to pilot next.
2. **Multi-worker split** — OpenNext can run middleware and server in separate Workers and "could
   split further"; fitting ~85 MB of app code under 10 MiB per Worker would need 5–8 Workers by route
   prefix, loses `opennextjs-cloudflare deploy`, preview URLs and skew protection, and the fit is
   unproven. Weeks, not days.
3. **Stay on Vercel** — the Hobby lane above is the working state; the Pro block was an invoice, not
   a platform limit.

### The lane, as built

|                 |                                                                                   |
| --------------- | --------------------------------------------------------------------------------- |
| Account         | Cloudflare `ce9a5376d149c808a0b97072421ba12f` (osmanabdout@hotmail.com), workers.dev subdomain `osmanabdout` |
| Worker          | `hogwarts` (never deployed — size gate)                                           |
| Adapter         | `@opennextjs/cloudflare` 1.20.6 on Next 16.3.4                                    |
| Database        | Neon branch `br-proud-breeze-adn79b1b` (a 2026-08-29 prod snapshot) was wired for the smoke test; the pinned commit's `prebuild` re-asserted the demo seed on it. Prod was never touched. The project is at its 10-branch limit, so no new branch was created |
| Crons           | None in `wrangler.jsonc` on purpose                                              |
| DNS             | Untouched                                                                         |

```bash
# runtime secrets (once) — from a pulled Vercel prod env; drops empties, Vercel/Turbo/Nx, Sentry
vercel env pull /tmp/prod.env --environment=production --scope databayt && rm -f .env.local
scripts/cf-secrets.sh /tmp/prod.env https://hogwarts.osmanabdout.workers.dev "<neon branch pooled url>"

# build the live commit from a clean export (+ the one file HEAD forgot), size gate, no deploy
CF_SOURCE=bb675c5af CF_OVERLAY="package.json pnpm-lock.yaml next.config.ts prisma/schema.prisma \
  src/lib/db.ts src/lib/db-adapter.browser.ts src/components/saas-marketing/pricing/lib/db.ts \
  wrangler.jsonc open-next.config.ts src/lib/platform-notification.ts" \
  scripts/deploy-cloudflare.sh /tmp/build.env --no-deploy
```

The build env file must carry the same `NEXT_PUBLIC_*` values as the secrets because `next build`
inlines them. Builds run at 2 workers / 3 GB heap; 9 workers + 8 GB and 4 + 4 GB were both killed
for memory on this 16 GB machine while other sessions had `next dev` and `tsc` resident.

### What is shared with the Vercel lane (all inert there)

- `next` 16.3.0 → 16.3.4 (+ `@next/mdx`, `eslint-config-next`). Reaches Vercel only on the next
  manual hobby deploy.
- `src/lib/db.ts` — when `DB_ADAPTER=pg` (set only in `wrangler.jsonc`) the client is built on
  `@prisma/adapter-pg` with `maxUses: 1`. `src/components/saas-marketing/pricing/lib/db.ts`
  re-exports the shared singleton. `global` → `globalThis`.
- `next.config.ts` — `.prisma/client` in `serverExternalPackages`; a Turbopack alias resolving
  `@prisma/adapter-pg` to `src/lib/db-adapter.browser.ts` in browser bundles; `pg-cloudflare` in
  `outputFileTracingIncludes`; `experimental.cpus` from `NEXT_BUILD_CPUS` when set.

Vercel never sees `wrangler.jsonc`, `open-next.config.ts`, `.open-next/`, or the two scripts.

### What the `workers.dev` host can and cannot prove

`hogwarts.osmanabdout.workers.dev` is not a known root domain, so `src/proxy.ts` takes its default
branch: marketing pages, login, and DB round-trips work. Tenant dashboards need a **wildcard
hostname** (`demo.<root>`) — on the pilot they are reachable only by the internal path
`/en/s/<school>/…`, and post-login redirects resolve an unknown root to `databayt.org`. Do **not**
use a `*.pilot.balqalam.com` wildcard: `cookieDomainForHost` would scope the pilot's session cookie
to `.balqalam.com` and send it to live prod. Phase 2 needs either a throwaway domain on the
Cloudflare account or an additive host shape in `src/lib/root-domain.ts` (like the existing
`tenant---branch.vercel.app` pattern).

### Removing the lane

Revert the pilot commits (`be65e69db`, `5317961f6`, `a4f39f535` and the docs commit). The Worker was never
created. The Neon snapshot branch `br-proud-breeze-adn79b1b` predates the pilot and can stay or go.
