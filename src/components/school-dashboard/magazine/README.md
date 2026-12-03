---
title: Magazine (the school's weekly digital magazine)
---

# Magazine

An **issue** is a sequence of designed **pages** (images). Admins publish issues;
every member of the school (student, guardian, teacher, staff, accountant, admin)
reads them in the app. Web: `/magazine`. Phones: `/api/mobile/magazine/*` (the
contract below is what the Android build is written against).

```
core.ts         plain, viewer-taking logic (web actions + mobile routes both call it)
actions.ts      "use server" wrappers, identity from the session, never an argument
queries.ts      reads, scoped by schoolId, mappers that sign image + PDF URLs
permissions.ts  MANAGE_ROLES (DEVELOPER, ADMIN, STAFF) · READ_ROLES (every school role)
validation.ts   zod
media.ts        signing + key prefixes (magazine/<schoolId>/<issueId>/…)
pages.ts        pure helpers: PDF page sizing, page order, stats, URL param (no db, no pdf.js)
listener/       shelf, issue home, full-screen reader (Embla carousel + zoom pane)
manage/         issues table, issue editor (images or one PDF), upload + pdf.js client
```

Web routes (under `(school-dashboard)/magazine/`): `/` shelf · `/[issueId]` issue home ·
`/[issueId]/[page]` reader (`page` is **1-based**) · `/manage`.

## Data

`prisma/models/magazine.prisma` (migration `20261203120000_magazine`, additive):
`MagazineIssue` (unique `(schoolId, number)`), `MagazinePage` (`order` 0-based, contiguous),
`MagazineRead` (unique `(userId, issueId)`, `lastPage` 0-based). Every row carries `schoolId`.
A reader sees only issues with `status = PUBLISHED` and `publishedAt <= now`; anything else,
including another school's id, is `404`.

## Mobile contract

Auth as the rest of `/api/mobile`: `Authorization: Bearer <jwt>` (+ `X-School-Id`, secondary;
the token's `schoolId` is authoritative). `401 { "error": "Unauthorized" }` without a token,
`401 { "error": "Invalid token" }` for a bad one.

**JSON is camelCase**, dates are ISO-8601 strings (UTC).

Errors: `{ "error": "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR" | "QUOTA_EXCEEDED" | "UNKNOWN" }`
with `403 / 404 / 400 / 413 / 500`. An unexpected failure is `500 { "error": "Internal server error" }`.

```ts
type IssueSummary = {
  id: string
  number: number // issue number, unique per school
  title: string
  coverUrl: string | null // signed https, valid 48 h; the first page's image when no cover is set
  accentColor: string // "#6b4a2f", hex; tint for headers and tiles
  publishedAt: string | null
  pageCount: number
  gameCount: number // pages with kind "GAME"
  lastPage: number | null // 0-based index of the last page THIS user opened; null = never opened
  isRead: boolean // true once the user opened the issue (lastPage != null)
}

type IssuePage = {
  id: string
  order: number // 0-based; pages come sorted by it
  imageUrl: string | null // signed https, valid 48 h
  width: number | null // pixels of the stored image (aspect ratio before the image loads)
  height: number | null
  section: string | null // chip: «الغلاف», «الطبيعة», «ركن المعلم»
  title: string | null
  summary: string | null
  kind: "PAGE" | "GAME"
}

type IssueDetail = IssueSummary & {
  editorLetter: string | null // «رسالة العدد»
  pdfUrl: string | null // the original PDF, signed, valid 48 h, served as an attachment
  pages: IssuePage[]
}
```

| Method | Path                                        | Body                   | Returns                      |
| ------ | ------------------------------------------- | ---------------------- | ---------------------------- |
| GET    | `/api/mobile/magazine`                      |                        | `{ issues: IssueSummary[] }` |
| GET    | `/api/mobile/magazine/issues/:issueId`      |                        | `{ issue: IssueDetail }`     |
| POST   | `/api/mobile/magazine/issues/:issueId/read` | `{ lastPage: number }` | `{ ok: true }`               |

- The list is **published only**, newest first (`publishedAt` desc, then `number` desc). The first
  item is the "latest issue"; the rest is the archive. Unread dot = `isRead == false`.
- `read`: `lastPage` is a **0-based index** (page 1 on screen = `0`; same as `IssuePage.order`),
  an integer `>= 0`; values past the last page are clamped. It is an idempotent upsert, safe to
  repeat. Call it (debounced, ~1 s) when the page changes and when leaving the reader. The first
  call is what flips `isRead` to true. Resume from `lastPage`.
- The web URL `/<lang>/magazine/<issueId>/<n>` is **1-based** (`n = order + 1`).

Example `GET /api/mobile/magazine`:

```json
{
  "issues": [
    {
      "id": "cm9f3k2x70001qz0abcd1234",
      "number": 12,
      "title": "عدد الحديقة",
      "coverUrl": "https://<bucket>.s3.<region>.amazonaws.com/magazine/<school>/<issue>/pages/1733100000000_page-001.jpg?X-Amz-...",
      "accentColor": "#6b4a2f",
      "publishedAt": "2026-12-03T08:00:00.000Z",
      "pageCount": 8,
      "gameCount": 2,
      "lastPage": 2,
      "isRead": true
    },
    {
      "id": "cm9f3k2x70002qz0efgh5678",
      "number": 11,
      "title": "عدد العودة للمدرسة",
      "coverUrl": null,
      "accentColor": "#1f4e79",
      "publishedAt": "2026-11-26T08:00:00.000Z",
      "pageCount": 6,
      "gameCount": 0,
      "lastPage": null,
      "isRead": false
    }
  ]
}
```

Example `GET /api/mobile/magazine/issues/cm9f3k2x70001qz0abcd1234`:

```json
{
  "issue": {
    "id": "cm9f3k2x70001qz0abcd1234",
    "number": 12,
    "title": "عدد الحديقة",
    "coverUrl": "https://<bucket>.s3.<region>.amazonaws.com/magazine/<school>/<issue>/pages/1733100000000_page-001.jpg?X-Amz-...",
    "accentColor": "#6b4a2f",
    "publishedAt": "2026-12-03T08:00:00.000Z",
    "pageCount": 8,
    "gameCount": 2,
    "lastPage": 2,
    "isRead": true,
    "editorLetter": "أهلًا بقرّاء المجلة! في هذا العدد نتجول في الحديقة.",
    "pdfUrl": "https://<bucket>.s3.<region>.amazonaws.com/magazine/<school>/<issue>/pdf/1733100000000_issue-12.pdf?X-Amz-...",
    "pages": [
      {
        "id": "cm9f3k2x70003qz0ijkl9012",
        "order": 0,
        "imageUrl": "https://<bucket>.s3.<region>.amazonaws.com/magazine/<school>/<issue>/pages/1733100000000_page-001.jpg?X-Amz-...",
        "width": 1131,
        "height": 1600,
        "section": "الغلاف",
        "title": "غلاف العدد",
        "summary": "أهلًا بكم في عدد الخريف.",
        "kind": "PAGE"
      },
      {
        "id": "cm9f3k2x70004qz0mnop3456",
        "order": 1,
        "imageUrl": "https://<bucket>.s3.<region>.amazonaws.com/magazine/<school>/<issue>/pages/1733100000001_page-002.jpg?X-Amz-...",
        "width": 1131,
        "height": 1600,
        "section": "الحديقة",
        "title": "ألغاز الفصول",
        "summary": "لعبة ذكاء عن فصول السنة.",
        "kind": "GAME"
      }
    ]
  }
}
```

Example `POST /api/mobile/magazine/issues/cm9f3k2x70001qz0abcd1234/read` with `{ "lastPage": 3 }`:
`{ "ok": true }`. A bad body (`{ "lastPage": "3" }`, `-1`) is `400 { "error": "VALIDATION_ERROR" }`.

### Signed URLs

`coverUrl`, `imageUrl` and `pdfUrl` are **S3 presigned GET URLs minted at read time, valid
48 hours**, not public CDN links (the upload bucket refuses anonymous reads; `cdn.databayt.org` is
the curated-media lane, never a user-upload one). The URL **changes on every response**: key image
caches by `page.id` (or `issue.id` + `order`), never by the URL. On a `403` from S3 (expired, e.g.
an app left open for two days) re-fetch `GET /issues/:id` and continue from the same page.
A row with no storage key (seed data, an external host) returns its plain https URL.
`pdfUrl` carries `Content-Disposition: attachment; filename="magazine-<number>.pdf"`.

## Notifications

Publishing an issue (first time, either from the editor's "publish now" or the table's publish
button) creates a `Notification` of type `magazine_issue` for **every user of the school**
(including the publisher), channels `in_app` + `push`, so the existing FCM / Web Push crons deliver
it (`process-push-notifications`). Title = the issue title, body = «صدر العدد N. اقرأه الآن.»
(English when the school's language is English). Unpublish then publish again notifies again.

Stored `metadata`:

```json
{
  "type": "magazine_issue",
  "issueId": "cm9f3k2x70001qz0abcd1234",
  "url": "/magazine/cm9f3k2x70001qz0abcd1234",
  "deep_link": "/magazine/cm9f3k2x70001qz0abcd1234"
}
```

What the **device receives** (FCM `data`, all strings; `buildFcmMessage` in `lib/notifications/push-fcm.ts`):
`{ "type": "magazine_issue", "issueId": "<id>", "notification_id": "<id>", "deep_link": "https://<school>.<root>/<lang>/magazine/<id>", "lang": "ar|en", "priority": "normal" }`.
`url` and `deep_link` of the metadata are replaced by the one absolute `deep_link`. Open
`GET /api/mobile/magazine/issues/<issueId>` for that id. (`type` is always set from the notification
row; `issueId` is the only magazine-specific key.)

## Upload (admin, web)

Same lane as the podcast (see `../podcast/README.md` "Upload"): direct-to-S3 presigned PUT; the
chunked `file/upload` pipeline is **not** used.

1. The editor picks the issue id (a UUID for a new issue; the existing id when editing), so the keys
   exist before the row does.
2. `requestMagazineUpload({ issueId, kind: "page" | "cover" | "pdf", filename, contentType, size })`
   (manager only) returns `{ uploadUrl, key, headers }`; `key` is
   `magazine/<schoolId>/<issueId>/{pages|cover|pdf}/<ts>_<name>`. Images: jpeg / png / webp, up to
   10 MB. PDF: up to 100 MB. Refused if `issueId` belongs to another school.
3. The browser PUTs the file. For a PDF, pdf.js (`@/components/file/pdfjs`) renders each page in the
   browser to a JPEG (long side 1600 px, quality 0.85, `fitPdfPage` in `pages.ts`), uploaded one by
   one, and the original PDF is uploaded to `pdfKey`.
4. `createMagazineIssue` / `updateMagazineIssue` save the pages in one go. Every `imageKey`,
   `coverKey` and `pdfKey` must sit under `magazine/<schoolId>/<issueId>/`; `pages` are replaced as
   a set with `order` normalised to `0..n-1`. A key no longer referenced is deleted from storage.
   A duplicate `number` in the school is `VALIDATION_ERROR` with `message: "number"`.
