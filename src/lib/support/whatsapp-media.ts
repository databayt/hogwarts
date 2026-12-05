// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Support-group WhatsApp media → private S3 evidence.
 *
 * Called from the webhook only for groups named in SUPPORT_WA_GROUPS. Never
 * throws and gives up after a deadline, so a slow Evolution API or S3 can
 * cost the item its media but never the webhook or the text.
 */

import { randomUUID } from "node:crypto"

import { putObject } from "@/lib/s3"
import { supportEvidenceCap, supportEvidencePrefix } from "@/lib/upload/presign"
import { downloadMedia } from "@/lib/whatsapp/evolution-client"

import type { SupportAttachment } from "./evidence"

const DEADLINE_MS = 25_000
const FILE_CAP = 25 * 1024 * 1024

const EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/webm": "webm",
  "audio/wav": "wav",
  "application/pdf": "pdf",
}

export async function captureWhatsAppEvidence(args: {
  instanceName: string
  schoolId: string | null
  key: { remoteJid: string; fromMe: boolean; id: string }
  kind: SupportAttachment["kind"]
  mime?: string
}): Promise<SupportAttachment | null> {
  try {
    return await Promise.race([
      capture(args),
      new Promise<null>((resolve) => setTimeout(resolve, DEADLINE_MS, null)),
    ])
  } catch (err) {
    console.error("[support-wa-media] capture failed:", err)
    return null
  }
}

async function capture(args: {
  instanceName: string
  schoolId: string | null
  key: { remoteJid: string; fromMe: boolean; id: string }
  kind: SupportAttachment["kind"]
  mime?: string
}): Promise<SupportAttachment | null> {
  const media = await downloadMedia(args.instanceName, args.key)
  if (!media?.base64) return null

  const mime = (media.mimetype || args.mime || "application/octet-stream")
    .split(";")[0]
    .trim()
    .toLowerCase()
  const bytes = Buffer.from(media.base64, "base64")
  const cap =
    args.kind === "file"
      ? FILE_CAP
      : supportEvidenceCap(`${args.kind}/${mime}`).maxBytes
  if (bytes.byteLength === 0 || bytes.byteLength > cap) return null

  const fromName = media.fileName?.match(/\.([A-Za-z0-9]{1,8})$/)?.[1]
  const ext = EXT[mime] ?? fromName?.toLowerCase() ?? "bin"
  const key = `${supportEvidencePrefix(args.schoolId)}/${randomUUID()}.${ext}`

  const ok = await putObject(key, bytes, mime)
  if (!ok) return null
  return { kind: args.kind, key, mime, size: bytes.byteLength }
}
