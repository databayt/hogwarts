---
title: Podcast (school radio)
issue: https://github.com/databayt/hogwarts/issues/542
---

# Podcast — the school radio

Admins publish **shows** and upload **episodes** (audio or video). Every member
of the school (student, guardian, teacher, staff, accountant, admin) listens.
Web: `/podcast`. Phones: `/api/mobile/podcast/*` (this file is the contract the
Android build is written against).

```
core.ts        plain, viewer-taking logic (web actions + mobile routes both call it)
actions.ts     "use server" wrappers, identity from the session, never an argument
queries.ts     reads, scoped by schoolId, mappers that sign media + cover URLs
permissions.ts MANAGE_ROLES (DEVELOPER, ADMIN, STAFF) · LISTEN_ROLES (every school role)
validation.ts  zod
media.ts       signing + key prefixes
```

## Mobile contract

Auth as the rest of `/api/mobile`: `Authorization: Bearer <jwt>` (+ `X-School-Id`,
secondary; the token's `schoolId` is authoritative). `401` without a token.

**JSON is camelCase** and dates are ISO strings. (Most existing mobile routes are
snake_case; the conversations list is camelCase too. This block is camelCase, by
decision on issue #542.) Optional `?lang=ar|en` returns the show title in
English when the show has one.

Errors: `{ "error": "FORBIDDEN" | "NOT_FOUND" | "VALIDATION_ERROR" }` with 403 / 404 / 400.

```ts
type Show = {
  id: string
  title: string
  author: string
  description: string | null
  coverUrl: string | null // signed, https, valid 48 h
  accentColor: string // "#6b4a2f", dark enough for white text
  category: string | null
  cadence: string | null // "كل أسبوع"
  episodeCount: number // published only
  latestPublishedAt: string | null
}

type Episode = {
  id: string
  showId: string
  showTitle: string
  showAccentColor: string // the show's accent, for cover-less tiles
  title: string
  description: string | null
  mediaUrl: string // stream this; see "Media URL"
  mediaType: "AUDIO" | "VIDEO"
  durationSec: number
  coverUrl: string | null // the show's cover when the episode has none
  publishedAt: string | null
  progress: { positionSec: number; completed: boolean } | null // THIS viewer
}
```

| Method | Path                                               | Body                                          | Returns                                                         |
| ------ | -------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| GET    | `/api/mobile/podcast`                              |                                               | `{ upNext: Episode \| null, shows: Show[], latest: Episode[] }` |
| GET    | `/api/mobile/podcast/shows/:showId`                |                                               | `{ show: Show, episodes: Episode[], isFollowing: boolean }`     |
| GET    | `/api/mobile/podcast/episodes/:episodeId`          |                                               | `{ episode: Episode, show: Show }`                              |
| GET    | `/api/mobile/podcast/library`                      |                                               | `{ shows: Show[], inProgress: Episode[] }`                      |
| POST   | `/api/mobile/podcast/shows/:showId/follow`         | `{ follow: boolean }`                         | `{ isFollowing: boolean }`                                      |
| POST   | `/api/mobile/podcast/episodes/:episodeId/progress` | `{ positionSec: number, completed: boolean }` | `{ ok: true }`                                                  |

- `upNext`: the in-progress episode with the latest progress; else the newest
  episode of a followed show; else the newest overall. `latest` is the 12 newest.
- `library.inProgress`: started, not completed, newest listening first.
- Listeners only ever see **published** shows and episodes (`publishedAt <= now`);
  anything else is `404`, including another school's id.
- Progress: save every 10 s while playing, on pause and on leaving the screen.
  It is an idempotent upsert, safe to repeat. At 95 % of `durationSec` the server
  marks it `completed` itself. Resume from `progress.positionSec`.

Example `GET /api/mobile/podcast`:

```json
{
  "upNext": {
    "id": "ep_1",
    "showId": "sh_1",
    "showTitle": "إذاعة الإبداع FM 101",
    "showAccentColor": "#6b4a2f",
    "title": "صباح الخير يا مدرسة",
    "description": "حلقة تجريبية",
    "mediaUrl": "https://<bucket>.s3.<region>.amazonaws.com/podcast/<school>/media/1733100000000_ep1.mp3?X-Amz-...",
    "mediaType": "AUDIO",
    "durationSec": 1800,
    "coverUrl": "https://<bucket>.s3.<region>.amazonaws.com/podcast/<school>/cover/1733_cover.jpg?X-Amz-...",
    "publishedAt": "2026-12-02T08:00:00.000Z",
    "progress": { "positionSec": 312, "completed": false }
  },
  "shows": [
    {
      "id": "sh_1",
      "title": "إذاعة الإبداع FM 101",
      "author": "إدارة المدرسة",
      "description": "إذاعة المدرسة",
      "coverUrl": null,
      "accentColor": "#6b4a2f",
      "category": "تعليم",
      "cadence": "كل أسبوع",
      "episodeCount": 2,
      "latestPublishedAt": "2026-12-02T08:00:00.000Z"
    }
  ],
  "latest": []
}
```

### Media URL: a signed URL, not a public CDN URL

`mediaUrl` (and `coverUrl`) are **S3 presigned GET URLs minted at read time, valid
48 hours**, not a `cdn.databayt.org` link:

- The upload bucket refuses anonymous reads, and `@/lib/s3` says never to fall back
  to an unsigned URL. `cdn.databayt.org` is the curated-media lane; user uploads
  are never put on it. A public URL would make every school's episodes
  world-readable.
- S3 serves HTTP range requests on a presigned URL, so `<audio>` and ExoPlayer
  can seek.
- 48 h covers a 4-hour listen and a phone left paused overnight (the signature is
  checked when a request starts; a stream already open is not cut at expiry).
- **The URL changes on every response.** Key your player's source by `episode.id`,
  never by the URL, and set it once per episode. If a request returns `403`
  (expired), re-fetch `GET /episodes/:id` and resume from the last position.
- A row with no storage key (seed data, an external host) returns its plain URL.

## Notifications

Publishing an episode creates a `Notification` of type `podcast_episode` for
each follower of the show (not the publisher), channels `in_app` + `push`, so the
existing FCM / Web Push crons deliver it. Title = show title, body = episode
title. `metadata`: `{ showId, episodeId, url: "/podcast/episode/<id>", deep_link: "/podcast/episode/<id>" }`.
Open `GET /api/mobile/podcast/episodes/<episodeId>` for that id.

## Upload (admin, web)

Large files do **not** go through the chunked `file/upload` pipeline: its client
base64-encodes each chunk with an argument spread (stack overflow at 5 MB), it
completes a multipart upload with the chunk SHA-256 as the part ETag (S3
rejects that), and its per-user limiter allows 100 MB an hour. Episodes use the
same direct-to-S3 presigned PUT as the lesson video (`@/lib/upload/presign`):

1. `requestPodcastUpload({ kind, filename, contentType, size })` (manager only)
   returns `{ uploadUrl, key, headers }`; the key is `podcast/<schoolId>/media/…`
   or `…/cover/…`.
2. The browser PUTs the file to `uploadUrl` (progress via XHR).
3. `createPodcastEpisode({ mediaKey: key, … })` verifies the key is under THIS
   school's prefix and exists (HEAD), records `sizeBytes`, and counts the bytes on
   `School.videoStorageUsedBytes`.

Allowed: `audio/mpeg, audio/mp4, audio/aac, audio/x-m4a, audio/ogg, audio/wav,
video/mp4`, up to 5 GB (S3's single-PUT ceiling).
