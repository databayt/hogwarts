// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// NOT a "use server" module. Every function takes the viewer as an argument,
// and a server action must never accept a caller-supplied identity. The web
// actions (`./actions.ts`) resolve the viewer from the NextAuth session and the
// tenant; the mobile routes resolve it from the Bearer token. Same shape as
// `podcast/core.ts`.

import { randomUUID } from "node:crypto"
import { PutObjectCommand } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import { db } from "@/lib/db"
import {
  dispatchNotificationsToAudience,
  resolveSchoolLang,
} from "@/lib/dispatch-notification"
import { deleteObject, getS3Client } from "@/lib/s3"

import { coverPrefix, isKeyUnderIssue, pagePrefix, pdfPrefix } from "./media"
import { normalizePageOrder } from "./pages"
import {
  ALLOWED_IMAGE_TYPES,
  ALLOWED_PDF_TYPES,
  canManageMagazine,
  canReadMagazine,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
} from "./permissions"
import {
  findIssueDetail,
  findManageIssue,
  listIssueSummaries,
  listManageIssues,
  readerIssueWhere,
} from "./queries"
import type {
  CoreResult,
  IssueDetailDTO,
  IssueSummaryDTO,
  MagazineViewer,
  ManageIssueDetail,
  ManageListDTO,
  ShelfDTO,
} from "./types"
import {
  issueCreateSchema,
  issueUpdateSchema,
  presignSchema,
  readSchema,
  type PageInput,
} from "./validation"

const ok = <T>(data: T): CoreResult<T> => ({ ok: true, data })
const fail = (
  error: Extract<CoreResult<never>, { ok: false }>["error"],
  message?: string
): CoreResult<never> => ({ ok: false, error, message })

const PRESIGN_EXPIRY_SECONDS = 60 * 30

function reader(viewer: MagazineViewer): CoreResult<never> | null {
  return canReadMagazine(viewer.role) && viewer.schoolId
    ? null
    : fail("FORBIDDEN")
}
function manager(viewer: MagazineViewer): CoreResult<never> | null {
  return canManageMagazine(viewer.role) && viewer.schoolId
    ? null
    : fail("FORBIDDEN")
}

/** A Prisma unique-constraint violation (the (schoolId, number) index). */
const isUniqueViolation = (e: unknown) =>
  typeof e === "object" &&
  e !== null &&
  (e as { code?: string }).code === "P2002"

// ---------------------------------------------------------------------------
// Reader
// ---------------------------------------------------------------------------

/** Published issues, newest first (the mobile list). */
export async function readIssues(
  viewer: MagazineViewer
): Promise<CoreResult<IssueSummaryDTO[]>> {
  const denied = reader(viewer)
  if (denied) return denied
  return ok(await listIssueSummaries(viewer))
}

/** The shelf: the newest issue as the hero, the rest as the archive. */
export async function readShelf(
  viewer: MagazineViewer
): Promise<CoreResult<ShelfDTO>> {
  const res = await readIssues(viewer)
  if (!res.ok) return res
  const [latest = null, ...archive] = res.data
  return ok({ latest, archive })
}

export async function readIssue(
  viewer: MagazineViewer,
  issueId: string
): Promise<CoreResult<IssueDetailDTO>> {
  const denied = reader(viewer)
  if (denied) return denied
  const issue = await findIssueDetail(viewer, issueId)
  if (!issue) return fail("NOT_FOUND")
  return ok(issue)
}

/**
 * Idempotent upsert, so the reader can save on every page change (debounced)
 * and on leaving without coordinating. `lastPage` is a 0-based index, clamped
 * to the issue's last page.
 */
export async function saveRead(
  viewer: MagazineViewer,
  issueId: string,
  input: unknown
): Promise<CoreResult<{ ok: true }>> {
  const denied = reader(viewer)
  if (denied) return denied
  const parsed = readSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")

  // An issue of another school (or an unpublished one) is not there to read.
  const issue = await db.magazineIssue.findFirst({
    where: { id: issueId, ...readerIssueWhere(viewer.schoolId) },
    select: { id: true, _count: { select: { pages: true } } },
  })
  if (!issue) return fail("NOT_FOUND")

  const lastPage = Math.min(
    parsed.data.lastPage,
    Math.max(0, issue._count.pages - 1)
  )
  await db.magazineRead.upsert({
    where: { userId_issueId: { userId: viewer.userId, issueId } },
    create: {
      schoolId: viewer.schoolId,
      userId: viewer.userId,
      issueId,
      lastPage,
    },
    update: { lastPage },
  })
  return ok({ ok: true })
}

// ---------------------------------------------------------------------------
// Manager: uploads
// ---------------------------------------------------------------------------

const sanitize = (s: string) => s.replace(/[^a-zA-Z0-9.-]/g, "_").slice(-80)

/**
 * A presigned direct-to-S3 PUT for a page image, a cover or the original PDF
 * (the podcast's lane, see its README "Upload": the chunked `file/upload`
 * pipeline is not used). The key sits under `magazine/<schoolId>/<issueId>/…`;
 * issue create/update refuse any key outside that prefix. `issueId` may name an
 * issue that does not exist yet (the form chooses it first), but never one that
 * belongs to another school.
 */
export async function presignMagazineUpload(
  viewer: MagazineViewer,
  input: unknown
): Promise<
  CoreResult<{
    uploadUrl: string
    key: string
    headers: Record<string, string>
    expiresIn: number
  }>
> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = presignSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  const { issueId, kind, filename, contentType, size } = parsed.data

  const isPdf = kind === "pdf"
  const types: readonly string[] = isPdf
    ? ALLOWED_PDF_TYPES
    : ALLOWED_IMAGE_TYPES
  const cap = isPdf ? MAX_PDF_BYTES : MAX_IMAGE_BYTES
  if (!types.includes(contentType) || size > cap) {
    return fail("VALIDATION_ERROR", "type or size not allowed")
  }

  const foreign = await db.magazineIssue.findFirst({
    where: { id: issueId, NOT: { schoolId: viewer.schoolId } },
    select: { id: true },
  })
  if (foreign) return fail("NOT_FOUND")

  const client = getS3Client()
  if (!client) return fail("UNKNOWN", "storage not configured")

  const prefix =
    kind === "pdf"
      ? pdfPrefix(viewer.schoolId, issueId)
      : kind === "cover"
        ? coverPrefix(viewer.schoolId, issueId)
        : pagePrefix(viewer.schoolId, issueId)
  const key = `${prefix}${Date.now()}_${sanitize(filename)}`
  const command = new PutObjectCommand({
    Bucket: process.env.AWS_S3_BUCKET!,
    Key: key,
    ContentType: contentType,
    ContentLength: size,
  })
  // @ts-expect-error - AWS SDK @smithy/types version mismatch between packages
  const uploadUrl: string = await getSignedUrl(client, command, {
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  })
  return ok({
    uploadUrl,
    key,
    headers: { "Content-Type": contentType },
    expiresIn: PRESIGN_EXPIRY_SECONDS,
  })
}

// ---------------------------------------------------------------------------
// Manager: issues
// ---------------------------------------------------------------------------

export async function manageListIssues(
  viewer: MagazineViewer
): Promise<CoreResult<ManageListDTO>> {
  const denied = manager(viewer)
  if (denied) return denied
  return ok(await listManageIssues(viewer.schoolId))
}

export async function manageGetIssue(
  viewer: MagazineViewer,
  issueId: string
): Promise<CoreResult<ManageIssueDetail>> {
  const denied = manager(viewer)
  if (denied) return denied
  const issue = await findManageIssue(viewer.schoolId, issueId)
  if (!issue) return fail("NOT_FOUND")
  return ok(issue)
}

const isHttpsOrPath = (v: string) =>
  /^https:\/\//i.test(v) || (v.startsWith("/") && !v.startsWith("//"))

/**
 * Every client-supplied key must sit under this school's and issue's prefix;
 * a URL must be https. Returns the first offending field, or null.
 */
function badReference(
  schoolId: string,
  issueId: string,
  d: {
    coverKey?: string | null
    coverUrl?: string | null
    pdfKey?: string | null
    pages?: PageInput[]
  }
): string | null {
  const key = (v: string | null | undefined) =>
    !!v && !isKeyUnderIssue(v, schoolId, issueId)
  const url = (v: string | null | undefined) => !!v && !isHttpsOrPath(v)
  if (key(d.coverKey)) return "coverKey"
  if (url(d.coverUrl)) return "coverUrl"
  if (key(d.pdfKey)) return "pdfKey"
  for (const p of d.pages ?? []) {
    if (key(p.imageKey)) return "imageKey"
    if (url(p.imageUrl)) return "imageUrl"
    if (!p.imageKey && !p.imageUrl) return "image"
  }
  return null
}

function pageRows(
  schoolId: string,
  pages: PageInput[]
): {
  schoolId: string
  order: number
  imageKey: string | null
  imageUrl: string | null
  width: number | null
  height: number | null
  section: string | null
  title: string | null
  summary: string | null
  kind: "PAGE" | "GAME"
}[] {
  return normalizePageOrder(pages).map((p) => ({
    schoolId,
    order: p.order,
    imageKey: p.imageKey || null,
    imageUrl: p.imageUrl || null,
    width: p.width ?? null,
    height: p.height ?? null,
    section: p.section || null,
    title: p.title || null,
    summary: p.summary || null,
    kind: p.kind,
  }))
}

export async function createIssue(
  viewer: MagazineViewer,
  input: unknown
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = issueCreateSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  const d = parsed.data
  const id = d.id ?? randomUUID()

  const bad = badReference(viewer.schoolId, id, d)
  if (bad) return fail("VALIDATION_ERROR", bad)
  if (d.publish && d.pages.length === 0) {
    return fail("VALIDATION_ERROR", "pages")
  }

  const now = new Date()
  try {
    await db.magazineIssue.create({
      data: {
        id,
        schoolId: viewer.schoolId,
        number: d.number,
        title: d.title,
        editorLetter: d.editorLetter || null,
        coverKey: d.coverKey || null,
        coverUrl: d.coverUrl || null,
        accentColor: d.accentColor,
        pdfKey: d.pdfKey || null,
        status: d.publish ? "PUBLISHED" : "DRAFT",
        publishedAt: d.publish ? now : null,
        createdById: viewer.userId,
        pages: {
          create: pageRows(viewer.schoolId, d.pages),
        },
      },
      select: { id: true },
    })
  } catch (e) {
    if (isUniqueViolation(e)) return fail("VALIDATION_ERROR", "number")
    throw e
  }
  if (d.publish) await notifyMembers(viewer, id)
  return ok({ id })
}

/**
 * Update the issue's fields; when `pages` is given, REPLACE the page set in one
 * transaction (order normalised to 0..n-1). Objects no longer referenced are
 * removed from storage, best-effort, after the commit.
 */
export async function updateIssue(
  viewer: MagazineViewer,
  issueId: string,
  input: unknown
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const parsed = issueUpdateSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION_ERROR")
  const d = parsed.data

  const found = await db.magazineIssue.findFirst({
    where: { id: issueId, schoolId: viewer.schoolId },
    select: {
      id: true,
      status: true,
      coverKey: true,
      pdfKey: true,
      pages: { select: { imageKey: true } },
    },
  })
  if (!found) return fail("NOT_FOUND")

  const bad = badReference(viewer.schoolId, issueId, d)
  if (bad) return fail("VALIDATION_ERROR", bad)
  if (found.status === "PUBLISHED" && d.pages && d.pages.length === 0) {
    return fail("VALIDATION_ERROR", "pages")
  }

  const { pages, ...fields } = d
  const data = {
    ...(fields.number !== undefined ? { number: fields.number } : {}),
    ...(fields.title !== undefined ? { title: fields.title } : {}),
    ...(fields.editorLetter !== undefined
      ? { editorLetter: fields.editorLetter || null }
      : {}),
    ...(fields.coverKey !== undefined
      ? { coverKey: fields.coverKey || null }
      : {}),
    ...(fields.coverUrl !== undefined
      ? { coverUrl: fields.coverUrl || null }
      : {}),
    ...(fields.accentColor !== undefined
      ? { accentColor: fields.accentColor }
      : {}),
    ...(fields.pdfKey !== undefined ? { pdfKey: fields.pdfKey || null } : {}),
  }

  try {
    if (pages) {
      await db.$transaction([
        db.magazineIssue.update({ where: { id: issueId }, data }),
        db.magazinePage.deleteMany({
          where: { issueId, schoolId: viewer.schoolId },
        }),
        db.magazinePage.createMany({
          data: pageRows(viewer.schoolId, pages).map((row) => ({
            ...row,
            issueId,
          })),
        }),
      ])
    } else {
      await db.magazineIssue.update({ where: { id: issueId }, data })
    }
  } catch (e) {
    if (isUniqueViolation(e)) return fail("VALIDATION_ERROR", "number")
    throw e
  }

  // Storage: drop what the new version no longer points at.
  const keep = new Set<string>(
    [
      fields.coverKey !== undefined ? fields.coverKey : found.coverKey,
      fields.pdfKey !== undefined ? fields.pdfKey : found.pdfKey,
      ...(pages
        ? pages.map((p) => p.imageKey)
        : found.pages.map((p) => p.imageKey)),
    ].filter((k): k is string => !!k)
  )
  const before = [
    found.coverKey,
    found.pdfKey,
    ...found.pages.map((p) => p.imageKey),
  ].filter(
    (k): k is string => !!k && isKeyUnderIssue(k, viewer.schoolId, issueId)
  )
  await Promise.all(
    before.filter((k) => !keep.has(k)).map((k) => deleteObject(k))
  )
  return ok({ id: issueId })
}

export async function deleteIssue(
  viewer: MagazineViewer,
  issueId: string
): Promise<CoreResult<{ id: string }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const found = await db.magazineIssue.findFirst({
    where: { id: issueId, schoolId: viewer.schoolId },
    select: {
      coverKey: true,
      pdfKey: true,
      pages: { select: { imageKey: true } },
    },
  })
  if (!found) return fail("NOT_FOUND")
  // Pages and reads go with the issue (ON DELETE CASCADE).
  await db.magazineIssue.delete({ where: { id: issueId } })
  const keys = [
    found.coverKey,
    found.pdfKey,
    ...found.pages.map((p) => p.imageKey),
  ].filter(
    (k): k is string => !!k && isKeyUnderIssue(k, viewer.schoolId, issueId)
  )
  await Promise.all(keys.map((k) => deleteObject(k)))
  return ok({ id: issueId })
}

/** Publish or unpublish. Publishing for the first time notifies every member. */
export async function setIssuePublished(
  viewer: MagazineViewer,
  issueId: string,
  publish: boolean
): Promise<CoreResult<{ id: string; status: "DRAFT" | "PUBLISHED" }>> {
  const denied = manager(viewer)
  if (denied) return denied
  const found = await db.magazineIssue.findFirst({
    where: { id: issueId, schoolId: viewer.schoolId },
    select: { id: true, status: true, _count: { select: { pages: true } } },
  })
  if (!found) return fail("NOT_FOUND")

  if (publish) {
    if (found.status === "PUBLISHED") {
      return ok({ id: issueId, status: "PUBLISHED" })
    }
    if (found.status === "DRAFT" && found._count.pages === 0) {
      return fail("VALIDATION_ERROR", "pages")
    }
    await db.magazineIssue.update({
      where: { id: issueId },
      data: { status: "PUBLISHED", publishedAt: new Date() },
    })
    await notifyMembers(viewer, issueId)
    return ok({ id: issueId, status: "PUBLISHED" })
  }
  await db.magazineIssue.update({
    where: { id: issueId },
    data: { status: "DRAFT", publishedAt: null },
  })
  return ok({ id: issueId, status: "DRAFT" })
}

/**
 * `Notification` rows (type `magazine_issue`) for EVERY member of the school,
 * on the in_app and push channels so the existing FCM / Web Push crons deliver
 * them (`process-push-notifications`). The device receives the `metadata` keys
 * as string data plus `type`, `notification_id` and an absolute `deep_link`.
 * Best-effort: a failed fan-out never fails the publish.
 */
async function notifyMembers(viewer: MagazineViewer, issueId: string) {
  try {
    const issue = await db.magazineIssue.findFirst({
      where: { id: issueId, schoolId: viewer.schoolId },
      select: {
        id: true,
        number: true,
        title: true,
      },
    })
    if (!issue) return
    const lang = await resolveSchoolLang(viewer.schoolId)
    const body =
      lang === "en"
        ? `Issue ${issue.number} is out. Read it now.`
        : `صدر العدد ${issue.number}. اقرأه الآن.`
    await dispatchNotificationsToAudience({
      schoolId: viewer.schoolId,
      type: "magazine_issue",
      title: issue.title,
      body,
      lang,
      actorId: viewer.userId,
      channels: ["in_app", "push"],
      metadata: {
        type: "magazine_issue",
        issueId: issue.id,
        url: `/magazine/${issue.id}`,
        deep_link: `/magazine/${issue.id}`,
      },
      targetScope: "school",
    })
  } catch (error) {
    console.error("[magazine] notifyMembers failed:", error)
  }
}
