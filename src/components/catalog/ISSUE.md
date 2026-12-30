# Catalog Block — Issue Tracker

**Status:** PRODUCTION READY (code paths); content/assets partial
**Completion:** 95%
**Last Updated:** 2026-09-27

---

## MVP Checklist

### Architecture

- [x] Global catalog (no schoolId) + schoolId-scoped bridges (SubjectSelection, ContentOverride, InstructorPreference, BookSelection)
- [x] School mirrors with `catalogXxxId` back-pointers (SchoolExam, SchoolAssignment, QuestionBank, SchoolBook, SchoolExamTemplate)
- [x] ContentStatus / ApprovalStatus / ContentVisibility enums used consistently
- [x] PUBLISHED-only filter on every school-facing read (global-search leak fixed 2026-06-10)

### Provisioning

- [x] `setupCatalogForSchool` + `setupDefaultsForSchool` + lazy `ensureSubjectSelections` self-heal
- [x] Progressive `findSubjects` fallback (country+curriculum → broad → `*` → US baseline)
- [x] Per-curriculum academic structure (`academic-config.ts`) — SD byte-identical, US 5+3+4, GB key stages, CBSE, generic fallback (de-Sudanized 2026-06-10)
- [x] Idempotency guards (skipIfExists inside transaction)
- [x] **Provisioning doctor** (`provision.ts`): `getProvisioningStatus` + `repairProvisioning` — detects/repairs missing stages (defaults → structure → selections → schedule → sections → timetable → join code), each stage isolated; wired into onboarding `after()`, manual `publishSchool`, and the operator tenants table ("Repair Provisioning") (2026-06-12)
- [x] `applyTimetableStructureForNewSchool` re-runs no longer duplicate periods (idempotency bug fixed 2026-06-12)
- [x] **Terms-aware schedule stage** (2026-06-12): `applyTimetableStructureForNewSchool` now derives the school year + N terms from `ACADEMIC_CALENDARS` (timetable/calendars.ts) by country/structure/date — SA 2-semester (post-1447 revert), AE/KW/GB 3-term, IN Apr–Mar year-wrap, regional GULF/MENA fallbacks; exactly one term `isActive` by date. SchoolYear matched by `yearName` (stale prior-year records no longer adopt new terms); weekConfig `termId` falls back to latest term when none is active (repair now converges). `resolveActiveTerm` priority-4 creates the full calendar set too.
- [x] **Doctor hardening** (2026-06-12): `weekConfigs` counted + flags `schedule`; `classroomTypes === 0` flags `sections`; unknown structure slug now FAILS the schedule stage loudly (was silently marked repaired). Docs: new `/docs/provision` (en+ar) owns the pipeline reference.
- [x] Stream patterns are curriculum-owned (`academic-config.ts` `streamSubjectPatterns`, SD-family only) — no more global bilingual keyword matching (2026-06-12)

### Request → Approval flow (opt-in)

- [x] School proposes subject/chapter/lesson (`Proposal`, ADMIN/DEVELOPER/TEACHER)
- [x] Operator review queue with pending badges (`/catalog/proposals`)
- [x] Approve publishes to catalog only — auto-bridge removed (opt-in, 2026-06-10)
- [x] Approve/reject notifications to proposer + school ADMINs (in-app + email, school-language aware)
- [x] Pinned "Requested by your school — now ready" section + Add CTA in the school picker
- [x] One-time reminder dialog (localStorage-dismissed, pin persists until added)

### Visibility / paid content

- [x] Operator flag management: `updateContentFlags` + shared content-flags dialog (visibility/status/price)
- [x] Approval also publishes (Question/Material/Assignment were stuck DRAFT-invisible — fixed 2026-06-10)
- [x] PAID guard: price>0 + 3-letter currency; PAID rejected for non-priceable types
- [x] Video paid gating end-to-end (Stripe VideoPurchase, signed CloudFront, null-URL unpurchased)
- [x] School subject on/off (`SubjectSelection.isActive`) + hide chapter/lesson/video (`ContentOverride`)
- [x] ContentOverride enforcement on subject detail page + admin Customize panel mounted (was orphaned — wired 2026-06-10)

### Seeds & pipeline

- [x] Registry-driven 12 curricula (`registry.ts`), generic tree engine (`engine.ts`)
- [x] Deep seeds: SD (g1-12 + 118 textbook PDFs), US (g1-12); GB deep tree from `curriculum/uk`
- [x] `content.ts` idempotent re-runs + typed CreateManyInput arrays (fixed 2026-06-10)
- [x] **SD real content, all grades** (2026-07-17): `sd-content.ts` ingests authored qbank+exams for g1–g12 — 102 subjects, 2,706 questions (100% chapter-mapped, 405 lesson-mapped → feeds the stream lesson practice quiz via `catalogLessonId`), 102 final exams (1,532 links). Quality gate junk-skips 22 template-generated g11/g12 files (>50% placeholder) — those keep `content.ts` synthetic rows; the synthetic guard is dynamic (questions tagged `"sd"`), not slug-based
- [x] `content.ts` prunes all-scope-null orphans each run (2026-07-17) — tree seeds SetNull chapter/lesson FKs on every rebuild, so chapter/lesson-scoped synthetic rows used to accumulate per seed cycle (g11-french had 218 exams; now bounded at ~110)
- [x] SD subject art prefers real per-subject keys `catalog/textbooks/<slug>/{thumbnail,banner,cover}.jpg` when the local file exists (2026-07-17) — `upload-textbooks-all.ts` now uploads thumbnail/banner (+ subjects without a textbook) and updates the four Subject fields; slug mapping shared via `resolveSdDbSlug` from `sd.ts`
- [x] **Real textbook covers for ALL SD grades** (2026-07-17): page-1 `cover.jpg` rendered via pdftoppm for the 116 textbooks that lacked one (g1 already had them) — 118/125 subjects carry a real cover, CDN-verified; the 5 concept-cover leftovers have no textbook.pdf. Assets live in BOTH `hogwarts-databayt` and `databayt-cdn` (the `cdn.databayt.org` origin — `catalog/**` keys must exist there or they 403)
- [x] SD lessons carry NO Video rows by design — the stream lesson player's `story.mp4` fallback is the intended surface for the whole SD tree (verified 0 rows, 2026-07-17)

### Tests & quality

- [x] Catalog suites green: 361 tests / 21 files (2026-06-12; was 332) — adds provisioning-doctor (10), banner-fallback (5), periods-idempotency suites
- [x] tsc 0 errors; no `as any` in catalog seeds/core
- [x] i18n: picker namespace `school.subjects.catalog` populated (en+ar) incl. pinned/reminder keys
- [x] Operator action errors are snake_case codes mapped at display time (`error-messages.ts` `catalogActionError`, prettify fallback) — no raw codes in toasts; approve/reject/delete flows no longer fail silently (2026-06-12)

### Docs

- [x] Single consolidated `/docs/catalog` hub (en+ar) — retired curriculum-engineering / us-curriculum / sudan-curriculum / concept pages with redirects
- [x] Block docs: README.md / CLAUDE.md / ISSUE.md (this file)

---

## Catalog repository switchover (2026-09-27)

- [x] Curricula moved to **github.com/databayt/catalog** (repo mirrors `cdn.databayt.org/catalog/`); 471 subjects, one schema, validator-gated; binaries pinned in `assets.lock.json`
- [x] `tree.ts` replaces sd.ts / sd-content.ts / engine.ts tree callers — adopts rows by pre-catalog slug (ids preserved), archives what the catalog dropped, rebuilds questions/exams from folders
- [x] Reader accepts the catalog `structure.json` shape (title objects, `textbook.pageOffset`) and the old one
- [x] Old SD subject slugs 308 → catalog ids (`legacy-slugs.ts`, `proxy.ts`)
- [x] Retired: upload-textbooks-all, gen-curriculum-structure, build-subject-dir-manifest, migrate-catalog-keys, flip-catalog-pointers, publish-qbank, sd-subject-dirs.json, rebuild-g1 (art-authoring kept as history in the catalog repo)
- [ ] **Production rollout** — Neon restore point → `CATALOG_CONCURRENCY=16 pnpm db:seed:single sd` against prod → `pnpm publish:cdn --apply --overwrite sd` + `pnpm assets push --apply --overwrite` in the catalog → deploy (reader + redirects) → verify
- [ ] Adopt gb / cbse / ib-dp / caie-igcse on prod (replaces `catalog-deploy-sync.ts` decisions on `gb-national-*` / `ib-diploma-*`)
- [ ] Depend on `@databayt/catalog` (git dep) instead of the copied `catalog-key.ts` / `clickview-key.ts` / `concepts-data.ts`
- [ ] Decide the superseded `sd-g10-literature` / `sd-g10-rhetoric` / `sd-g10-arabic-advanced` rows (not in the catalog; left untouched)

## P1 — production gaps (next)

- [x] **SD textbook currency — APPLIED locally 2026-09-04** (`curriculum/sd/TEXTBOOK_AUDIT.md` → APPLIED): grade 10 now carries the NEW national curriculum set (NCCER 2025 first editions — 4 new subjects التربية الوطنية / ريادة الأعمال / الفيزياء / اللغة العربية الموحدة, 8 replaced in place incl. art → التربية الفنية and computer-science → تكنولوجيا المعلومات والاتصالات); primary/middle/g12 gaps closed (g3 science + English pupil's book, g4 math PDF + science, g6 art + science, g8 geography + التربية الوطنية, g12 SPINE 6 + الرياضيات المتخصصة merged). Old editions archived under `<subject>/_old/<label>/`; the three superseded g10 Arabic sub-book dirs moved to `curriculum/sd/_old/2026-09-04/g10/`. Local seed: 10 subjects created, 850 chapters / 4,065 lessons; `curriculum.json` + `sd.ts` (g6 `art→arts`) + `concepts-data.ts` (civics/economics) updated; tsc clean.
- [x] **SD textbook update — DEPLOYED 2026-09-04 (evening)**: assets uploaded with `--force --only` to both buckets (65 objects each, 0 failed), CloudFront invalidated for the 12 replaced slugs, production seeded `sd` (Matched 120 / Created 10) then `sd-content` (87 subjects, 2,608 questions, 87 exams — production had NO SD content before this); verified 130 / 855 / 4,090, `sd-g10-arabic.cover` on the concept key, all 32 g10 school selections intact; CSV restore point taken before seeding. The Vercel app build was NOT run (working tree carries another session's uncommitted work; only the docs page waits on it).
- [x] **SD grade 12 — verified 2026-09-04, gaps fixed 2026-09-05 (local; `TEXTBOOK_AUDIT.md` → "Grade 12 gaps fixed")**: 20/20 books current (old curriculum, printed years 2005–2015). The 13 legacy pdftotext structures were rebuilt from the books' own TOCs (e.g. basic maths 2/5 → 6/39, specialised Arabic 2/4 → 24/37, engineering 5/15 → 4/81) and 5 subjects added (الفنون والتصميم → `sd-g12-arts-design`, دراسات أدبية ولغوية, التربية الرياضية, التربية المسيحية, الدراسات الإسلامية اختياري — the last found on al-amgaad's Drive). g12 is now 25 subjects / 192 chapters / 870 lessons locally; SD 135 / 885 / 4,372. Question banks kept where the legacy unit order tracked the book, archived (7 subjects) where it did not.
- [x] **SD grade 12 — Markdown twins (2026-09-05)**: every `g12/<subject>/textbook.pdf` has a `textbook.md` beside it and on BOTH buckets (then `catalog/textbooks/<slug>/textbook.md`; since the 2026-09-27 catalog migration the key is `catalog/<cur>/<grade>/<subject>/textbook.md`, beside `textbook.pdf` — check with `pnpm twins` in databayt/catalog); the uploader gained the asset + `--assets` filter. Produced by the new kun keyword `textbook` (`~/.claude/skills/textbook/scripts/textbook-md.py`: MarkItDown CLI → RTL repair → measured grade → tesseract OCR fallback). Final yield **21 A + 4 B**: 7 from the text layer, 18 via OCR (prose reliable; formulas, equations, tables come out as noise — see the ledger's spot check). No Subject field points at the .md (deterministic key); adding one is a schema decision. Next: the same command over g11 and g10, then other curricula.
- [x] **SD grade 11 — structures rebuilt + Markdown twins (2026-09-05, local + CDN; `TEXTBOOK_AUDIT.md` → "Grade 11")**: the 18 legacy pdftotext structures (generic «wahed-01» / «الوحدة الأولى» units, mostly 0 lessons; chemistry was already official) were rebuilt from the books' own tables of contents — g11 is now 19 subjects / 122 chapters / 511 lessons (e.g. grammar 10/0 → 6/20, specialised Arabic 0/0 → 25/25, physics 4/0 → 5/33, SPINE 5 1/0 → 12/60); SD 135 / 888 / 4,501 locally. Printed years 2007–2012 where printed (8 books undated; PDF files 2006–2016). Question banks kept where the legacy unit order tracked the book, archived for 6 (grammar, rhetoric, French, family sciences, Islamic, physics); 5 legacy files were template junk the ingest already skipped (literature, art, engineering, military, Quran). All 19 `textbook.md` twins are beside the PDFs and on BOTH buckets (15 A + 4 B; 14 via OCR). Two engine fixes landed in kun on the way: the twin script now resolves the book language (override → structure.json → sniff) instead of defaulting to Arabic — SPINE 5 and the French method book had been OCR'd as Arabic and their noise graded "A" — and gained `--front-matter-only` to re-stamp identity after a structure rebuild.
- [x] **Textbook harness — verification loops, adjudication and a benchmark (2026-09-11, kun)**: the `textbook` keyword is now a six-phase harness (`~/kun/.claude/workflows/textbook.js`: Prepare → Transcribe → Assemble → Verify → Adjudicate → Persist) plus a benchmark runner (`textbook-bench.js`). Verification is a blind second read scored on six axes (`md-agreement.py`: seq/bow/num/lat/labels/struct) with a failure class per page; structure is linted on the reader's own grammar (`md-structure.py`, ported from `textbook/parse.ts`) incl. tables without a printed grid, composed captions, mirrored tables; every disagreement is settled against the scan and native-density crops by the new `adjudicate` agent, which also teaches the per-book contract (`textbook-contract.py --observe`). Benchmark: `~/kun/.claude/evals/textbook/manifest.json` — 30 biology pages across dense/unreadable labels, diagram-as-table, RTL/notation tables, repair traps, edge and control pages, with objective assertions; the shipped twin scores 96.2 % (482/501) and fails exactly on the known weaknesses (p196 interpreted labels + dropped أنثى, p146/150 diagram-as-table, p144 invented header, p60 six illegible marks recoverable at native density). Nothing uploaded; the CDN twin is unchanged. Next: `Workflow({ name: "textbook", args: { book: "/Users/abdout/hogwarts/curriculum/sd/g12/biology", mode: "verify" } })` to adjudicate the 15 queued pages, then `textbook bench` after any contract change.
- [x] **SD grades 1–11 — chapter and lesson art authored (2026-09-20, local; tooling in `scripts/catalog/art-authoring/`)**: every chapter of the 110 g1–g11 structure files now carries `concept` + `image` (620 chapters; 646 lesson overrides, the other 2,628 lessons inherit) — 407 distinct covers, all present on `cdn.databayt.org`, concepts in the 2026-09-20 generic names. Applied to `structure.json` by positional splice (18 files are hand-formatted; a re-dump would reformat them), originals in `curriculum/sd/_old/2026-09-20-pre-art-authoring/`, and to the local DB in place (`dbsync.py`, no delete/recreate): g1–g6 and g11 are 100 % on topic covers, g12 already was; g7–g10 stop at 59/67 · 58/66 · 61/106 · 95/122 chapters because the local DB still holds 88 chapters / 470 lessons of superseded editions with no structure file. Cover use 147 → 436 of 897. **The finding that shaped it: a topic name says nothing reliable about the artwork** — `literary-contexts` is a woman in a backless dress (an agent had put it on "From Surat Luqman"), the three `financial-literacy` covers are piggy banks, `historical-inquiry` is a European ship with a cross on its sail (it was on nine Sudanese-history chapters), `ethical-debates` shows a halo and a devil's tail, `independence-day` the US flag, `foundational-documents` "We the People"; and the reverse — `ramadan`, `islam` and `respectful-relationships`, banned by name, are a lantern, beads-rug-book and a handshake. Faith subjects were therefore authored by hand from an 89-cover palette that was viewed, and all 411 chosen covers were checked on contact sheets before applying.
- [ ] **SD art — owed**: (a) **grade 12 carries the same flaws** and was out of scope: `high-literary-contexts` on the Quran / Surat An-Nur chapters and on Arabic literature, `high-financial-literacy` (piggy bank) on the Islamic "Economic System", `high-ethical-debates` on jurisprudence, `high-historical-inquiry` on Sudanese history — re-run `scripts/catalog/art-authoring/validate.py` over g12 and swap from `faith-palette.txt`. (b) Deploy-gated: prod gets this through the next `sd` → `sd-content` run with the local tree present; the published `catalog/sd/g*/<dir>/structure.json` objects are stale until re-published. (c) g3 geography and g3 math have 9 chapters with **0 lessons** in the local DB though their structure files list 65 — the seed builds lessons from lesson directories, which these two subjects lack. (d) 88 stale g7–g10 chapters of superseded editions still sit in the local DB on generic concept art. (e) Military science leans on `high-revolutionary-war-tactics-and-artifacts` (an American Continental soldier), as g12 does — the vocabulary has nothing Sudanese; a candidate for owned art.
- [x] **SD grade 12 — textbook URL contract + verified twins (2026-10-10/11)**: every sd-g12 subject serves `cdn.databayt.org/catalog/sd/g12/<dir>/textbook.{pdf,md}` (checked by `pnpm twins sd --grade g12 --cdn` in databayt/catalog: 25/25 live, md drift 0). 8/25 are vision twins that pass the twin gate (agriculture .997, arabic-rhetoric .980, arabic-grammar .978, math .967, physics .953, biology .952, chemistry .946, math-specialized .936); the other 17 are converted by kun's nightly textbook loop (databayt/catalog#1). **Prod**: `catalog_subjects.pdf` repointed for sd-g12-biology + sd-g12-physics (were `catalog/textbooks/<slug>/textbook.pdf`, so physics readers got the OCR twin) and sd-g12-islamic-studies (was `catalog/sd/g12/islamic/`); all 25 rows now canonical. Their `cover` keys still use the old prefixes (they serve fine; the next catalog-tree seed aligns them). The reader's parser accepts every landed twin (all pages, 0 empty). `load.ts` derives URLs via `catalogSibling`.
- [x] **SD grade 12: three more fully checked twins live (2026-12-30)**: agriculture (149 pages), history (276, was plain extracted text) and military-science (174, was OCR), every page read twice and 0 in dispute (databayt/kun#633). physical-education is ready but 17 of 143 pages have unreadable print, so it waits for a person.
- [ ] **SD grades 11–12 — deploy-gated remainder**: upload the 5 new g12 subjects' assets (`--force --only=` the five new slugs; the 13 restructured g12 subjects and all 18 restructured g11 subjects need no upload — their twins are already on both buckets), prod `db:seed:single sd` then `sd-content` (carries the g11 rebuild too); re-author question banks for the 7 archived subjects (basic maths, specialised Arabic, computer science, geography, history, Islamic, physics); التربية الإسلامية الخاصة remains unobtainable (rowadaltamayoz.com host dead — the only site that ever carried it).
- [ ] **SD textbook update — owed**: (a) **Re-author qbank/exams** for the 11 replaced subjects — their old-curriculum questions never reached production (0 SD questions there before today), so production has NO questions for them until re-authored; locally they sit chapter-less at subject scope. (b) **Decide the superseded rows** `sd-g10-literature` / `sd-g10-rhetoric` / `sd-g10-arabic-advanced` (PUBLISHED on prod, 2+1+1 school selections; cascade on delete). (c) Still not online: g3 SMILE Starter 3, g6 SMILE Book 4, g8 التربية الفنية, new-curriculum g10 books for القرآن/الفرنسية/الأسرية/العسكرية/English/المسيحية, any new g11 book (2026/27 opened Sept 2026; aggregator "2026" g11 lists are the old taxonomy). (d) g5 duplicate dirs (home-economics≡clothing, technology≡ict) undecided. (e) Browser caveat: textbook objects are `immutable, max-age=1y` and the URL builder has no version parameter — a user who opened an old PDF keeps it until their cache expires.
- [ ] **Live-DB seed sync** (deploy-gated): now ONE command — `pnpm tsx scripts/catalog-deploy-sync.ts` (plan-mode report by default; `--execute` deletes only UNREFERENCED stale `gb-national-g*`/`ib-diploma-g*` rows — referenced ones are listed for manual migration since SubjectSelection/Enrollment CASCADE — then seeds registry/gb/cbse/caie-igcse/ib/concepts/banners). Run ONLY after a "deploy" + Neon branch-before-touch.
- [ ] **Asset uploads** (external; the code side is now resilient): textbook PDFs Sudan-only; lesson thumbnails US-only; real lesson mp4s missing (seed now HEAD-probes and only registers videos whose mp4 exists, removing stale rows); banner seed now guarantees 23/23 concepts by borrowing the nearest covered neighbor; book covers still on OpenLibrary until `scripts/snapshot-book-covers.ts` runs in an env with valid AWS creds; material files still null (cards are now clickable the moment a `fileUrl`/`externalUrl` lands).
- [x] **Partial-failure recovery** — provisioning doctor shipped 2026-06-12 (see Provisioning above).
- [x] **`schoolLevel="middle"` provisioning gap** (2026-07-12) — `setup.ts` now maps `middle` → Grades 7-9 year levels + `["MIDDLE"]` catalog level; previously a middle school got ZERO year levels and fell back to all-3-levels catalog. `secondary` intentionally keeps its historical 7-12 coverage (`["MIDDLE","HIGH"]`) — do not narrow it without a data migration for existing schools.
- [ ] **Arab nationals depth**: SA/EG/AE/QA/KW/JO are subjects-only (no chapters/lessons) pending ministry TOCs; transnational deep coverage is single-grade (CAIE g10, IB g12, CBSE g10).

## P2 — tracked improvements

- [x] Extract timetable/section auto-provision out of `setup.ts` — moved to `provision.ts` with the doctor; setup.ts 1,666→1,063 lines (2026-06-12)
- [ ] Batch national seeders (~2,850 sequential awaits; SD seed 822s) with createMany/bulk SQL
- [x] `getSubjectStreamType` folded into academic-config as per-curriculum `streamSubjectPatterns` (SD-family only); dead `getDefaultWeeklyPeriods` deleted — live path was already `getReferenceWeeklyPeriods` (2026-06-12)
- [x] `Quiz` model — DECIDED 2026-06-12: keep as reserved schema (zero readers/writers in app code; the course-page "quiz" stat counts PUBLISHED exams, deliberately). Docs say "Defined; not seeded". Dropping the table is a destructive migration → only with explicit approval if the quiz feature is descoped for good.
- [ ] Sudan TOC extraction quality: grades 10-12 have ~71% of subjects with 0 lessons (garbled pdftotext)
- [ ] Dedicated `proposal_approved` / `proposal_rejected` NotificationTypes (Postgres ALTER TYPE + 5-file fan-out) if metadata.kind proves limiting
- [ ] Exam / question-bank purchase flow (mirror VideoPurchase) — fields already exist
- [x] `Exam.examType` typing — DECIDED 2026-06-12: NOT a catalog-scoped fix. Two live vocabularies coexist (school exams: `"MIDTERM"`-style uppercase ×23 call sites; catalog/templates: lowercase `"midterm"/"final"/"chapter_test"/"practice"/"custom"`). Unifying is an exams-block refactor + a data migration; tracked there.

## Deferred / out of scope (decided 2026-06-10)

- Exam/question Stripe purchases (manage-flags only this round)
- Dual on-disk US curriculum merge (`curriculum/us` Aldar variant stays unmerged)
- Per-school catalog pricing overrides


## Grade labels — global key + country presets (2026-10-06)

- One module `src/lib/grade/` (keys, presets, `gradeLabel`, `gradeRangeLabel`, `parseGrade`); server lookup `getSchoolGradeCountry(schoolId)` in `src/lib/grade/school.ts`.
- Global key `pre · kg1 · kg2 · g1…g12` (= `AcademicGrade.gradeNumber` -2, -1, 0, 1…12). Countries pick a naming preset; only **SD** is built: `الأول ابتدائي … الثالث ثانوي`, `روضة أولى / ثانية`, English stays `Grade n`. Everyone else uses `default` (`الصف السابع`).
- `parseGrade` / `extractGradeNumber` read keys and SD stage names (`الأول متوسط` = 7, previously parsed as 1).
- 2026-10-07 sweep: ~150 grade surfaces audited. Code paths now label from `gradeNumber`/stored value + school country: admission tables/detail/placement/offer, inquiry + tour + apply fees, newcomer step, ID-card filter, classrooms column, subject picker, teacher editor chips, qbank subject labels, Lumos cards/search/lesson + mobile lesson API. New Sudan schools get Arabic preset `YearLevel` names at setup; demo seed + tenant seeds no longer look year levels up by name.
- Open: ~65 screens still print stored `AcademicGrade.name` / `YearLevel.levelName` / `Section.name` — fixed by data, not code: `prisma/scripts/rename-grades-to-preset.ts` (dry run by default, `--apply`), local dry run = 250 renames across 5 SD schools. Prod run needs Abdout's go + a Neon restore point. Admission still stores Arabic prose in `applyingForClass`. Presets for SA/EG/GB/CBSE not written. Unused dict keys left in place: `lumos.courses.gradeOrdinals`, `lumos.search.gradeLabel`, `teachers.subjectsEditor.gradeShort`.
