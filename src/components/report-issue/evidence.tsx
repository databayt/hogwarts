// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

/**
 * Evidence for a report — up to 5 files (screenshots, a screen-recording
 * video) and one voice note, signed-in users only. Files go straight to S3
 * through /api/support/presign at submit time; the report then carries
 * `{kind, key, mime, size}` for each, never a URL.
 */
import * as React from "react"
import { Loader2, Mic, Paperclip, Square, Trash2, X } from "lucide-react"

import { Button } from "@/components/ui/button"

import type { ReportDict } from "./dictionary"

export interface EvidenceAttachment {
  kind: "image" | "audio" | "video" | "file"
  key: string
  mime: string
  size: number
}

export const MAX_EVIDENCE = 5
export const MAX_VOICE_SECONDS = 120

const MB = 1024 * 1024
const ACCEPT =
  "image/png,image/jpeg,image/webp,image/heic,video/mp4,video/webm,video/quicktime"

// Mirrors supportEvidenceCap in src/lib/upload/presign.ts (the server decides).
function capFor(mime: string): number {
  if (mime.startsWith("video/")) return 100 * MB
  if (mime.startsWith("audio/")) return 20 * MB
  return 10 * MB
}

function kindOf(mime: string): EvidenceAttachment["kind"] {
  if (mime.startsWith("video/")) return "video"
  if (mime.startsWith("audio/")) return "audio"
  return "image"
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, "0")}`
}

interface Voice {
  blob: Blob
  mime: string
  seconds: number
}

export function useEvidence(enabled: boolean, t: ReportDict) {
  const [files, setFiles] = React.useState<File[]>([])
  const [voice, setVoice] = React.useState<Voice | null>(null)
  const [recording, setRecording] = React.useState(false)
  const [elapsed, setElapsed] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  const recorder = React.useRef<MediaRecorder | null>(null)
  const stream = React.useRef<MediaStream | null>(null)
  const timer = React.useRef<ReturnType<typeof setInterval> | null>(null)

  const count = files.length + (voice ? 1 : 0)

  const releaseMic = React.useCallback(() => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
    stream.current?.getTracks().forEach((track) => track.stop())
    stream.current = null
  }, [])

  // Never leave the microphone open behind a closed dialog.
  React.useEffect(
    () => () => {
      if (recorder.current?.state === "recording") recorder.current.stop()
      releaseMic()
    },
    [releaseMic]
  )

  const addFiles = React.useCallback(
    (list: FileList | null) => {
      if (!list) return
      setError(null)
      const next = [...files]
      for (const file of Array.from(list)) {
        if (next.length + (voice ? 1 : 0) >= MAX_EVIDENCE) {
          setError(t.attachTooMany)
          break
        }
        if (file.size > capFor(file.type)) {
          setError(t.attachTooLarge)
          continue
        }
        next.push(file)
      }
      setFiles(next)
    },
    [files, voice, t]
  )

  const removeFile = (index: number) =>
    setFiles((cur) => cur.filter((_, i) => i !== index))

  const startRecording = React.useCallback(async () => {
    setError(null)
    if (count >= MAX_EVIDENCE) return setError(t.attachTooMany)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = media
      const mime = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4"
      const rec = new MediaRecorder(media, { mimeType: mime })
      const chunks: Blob[] = []
      rec.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)
      let seconds = 0
      rec.onstop = () => {
        releaseMic()
        setRecording(false)
        if (chunks.length > 0)
          setVoice({ blob: new Blob(chunks, { type: mime }), mime, seconds })
      }
      recorder.current = rec
      rec.start()
      setRecording(true)
      setElapsed(0)
      timer.current = setInterval(() => {
        seconds += 1
        setElapsed(seconds)
        if (seconds >= MAX_VOICE_SECONDS && rec.state === "recording")
          rec.stop()
      }, 1000)
    } catch {
      releaseMic()
      setRecording(false)
      setError(t.voiceDenied)
    }
  }, [count, releaseMic, t])

  const stopRecording = () => {
    if (recorder.current?.state === "recording") recorder.current.stop()
  }

  const setUploadError = React.useCallback(() => setError(t.uploadFailed), [t])

  const clear = React.useCallback(() => {
    setFiles([])
    setVoice(null)
    setError(null)
  }, [])

  /** Presign + PUT every item; throws when any step fails. */
  const upload = React.useCallback(async (): Promise<EvidenceAttachment[]> => {
    const items: { name: string; blob: Blob; mime: string }[] = [
      ...files.map((f) => ({ name: f.name, blob: f as Blob, mime: f.type })),
      ...(voice
        ? [{ name: "voice.webm", blob: voice.blob, mime: voice.mime }]
        : []),
    ]
    const out: EvidenceAttachment[] = []
    const presign = async (item: (typeof items)[number], store?: "s3") => {
      const res = await fetch("/api/support/presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: item.name,
          contentType: item.mime,
          size: item.blob.size,
          ...(store ? { store } : {}),
        }),
      })
      if (!res.ok) throw new Error("presign")
      return (await res.json()) as { presignedUrl: string; key: string }
    }
    const put = async (url: string, item: (typeof items)[number]) => {
      try {
        const res = await fetch(url, {
          method: "PUT",
          headers: { "Content-Type": item.mime },
          body: item.blob,
        })
        return res.ok
      } catch {
        return false
      }
    }
    for (const item of items) {
      let { presignedUrl, key } = await presign(item)
      let stored = await put(presignedUrl, item)
      // The report service's upload URL is another origin: if the browser or
      // the service refuses it, the same file goes to our own bucket instead.
      if (!stored && key.startsWith("uploads/")) {
        ;({ presignedUrl, key } = await presign(item, "s3"))
        stored = await put(presignedUrl, item)
      }
      if (!stored) throw new Error("put")
      out.push({
        kind: kindOf(item.mime),
        key,
        mime: item.mime,
        size: item.blob.size,
      })
    }
    return out
  }, [files, voice])

  return {
    enabled,
    files,
    voice,
    recording,
    elapsed,
    error,
    count,
    addFiles,
    removeFile,
    startRecording,
    stopRecording,
    deleteVoice: () => setVoice(null),
    clear,
    setUploadError,
    upload,
  }
}

export type Evidence = ReturnType<typeof useEvidence>

export function EvidenceRow({
  evidence,
  t,
  busy,
}: {
  evidence: Evidence
  t: ReportDict
  busy: boolean
}) {
  const input = React.useRef<HTMLInputElement>(null)
  if (!evidence.enabled) return null
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPT}
          onChange={(e) => {
            evidence.addFiles(e.target.files)
            e.target.value = ""
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || evidence.recording}
          onClick={() => input.current?.click()}
        >
          <Paperclip className="size-4" aria-hidden />
          {t.attach}
        </Button>
        {evidence.recording ? (
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={evidence.stopRecording}
          >
            <Square className="size-4" aria-hidden />
            {t.voiceStop} · {clock(evidence.elapsed)} /{" "}
            {clock(MAX_VOICE_SECONDS)}
          </Button>
        ) : (
          !evidence.voice && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void evidence.startRecording()}
            >
              <Mic className="size-4" aria-hidden />
              {t.voiceRecord}
            </Button>
          )
        )}
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      </div>
      {(evidence.files.length > 0 || evidence.voice) && (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {evidence.files.map((file, i) => (
            <li
              key={`${file.name}-${i}`}
              className="bg-muted flex max-w-[11rem] items-center gap-1 rounded-full py-1 ps-3 pe-1"
            >
              <span className="truncate">{file.name}</span>
              <button
                type="button"
                disabled={busy}
                onClick={() => evidence.removeFile(i)}
                aria-label={t.attachRemove}
                className="hover:bg-accent rounded-full p-0.5"
              >
                <X className="size-3" aria-hidden />
              </button>
            </li>
          ))}
          {evidence.voice && (
            <li className="bg-muted flex items-center gap-1 rounded-full py-1 ps-3 pe-1">
              <Mic className="size-3" aria-hidden />
              <span dir="ltr">{clock(evidence.voice.seconds)}</span>
              <button
                type="button"
                disabled={busy}
                onClick={evidence.deleteVoice}
                aria-label={t.voiceDelete}
                className="hover:bg-accent rounded-full p-0.5"
              >
                <Trash2 className="size-3" aria-hidden />
              </button>
            </li>
          )}
        </ul>
      )}
      {evidence.error && (
        <p className="text-destructive text-xs" role="alert">
          {evidence.error}
        </p>
      )}
    </div>
  )
}
