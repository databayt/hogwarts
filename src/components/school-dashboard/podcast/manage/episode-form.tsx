// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useRef, useState } from "react"
import { FileAudio, ImagePlus, Loader2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

import {
  createPodcastEpisode,
  requestPodcastUpload,
  updatePodcastEpisode,
} from "../actions"
import { fill, formatDuration } from "../format"
import {
  ALLOWED_COVER_TYPES,
  ALLOWED_MEDIA_TYPES,
  MAX_COVER_BYTES,
  MAX_MEDIA_BYTES,
  mediaTypeOfMime,
} from "../permissions"
import type { ManageEpisodeRow, ManageShowRow } from "../types"
import { usePodcastLabels } from "../use-labels"
import { putWithProgress, readDuration } from "./client"

interface Uploaded {
  key: string
  name: string
  mime: string
  durationSec: number
}

export function EpisodeFormDialog({
  open,
  onOpenChange,
  shows,
  episode,
  defaultShowId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shows: ManageShowRow[]
  episode: ManageEpisodeRow | null
  defaultShowId?: string
}) {
  const { labels, lang, dir } = usePodcastLabels()
  const f = labels.manage.form
  const [showId, setShowId] = useState(
    episode?.showId ?? defaultShowId ?? shows[0]?.id ?? ""
  )
  const [title, setTitle] = useState(episode?.title ?? "")
  const [description, setDescription] = useState(episode?.description ?? "")
  const [publish, setPublish] = useState(false)
  const [media, setMedia] = useState<Uploaded | null>(null)
  const [coverKey, setCoverKey] = useState<string | null>(null)
  const [coverPreview, setCoverPreview] = useState<string | null>(
    episode?.coverUrl ?? null
  )
  const [percent, setPercent] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const mediaRef = useRef<HTMLInputElement>(null)
  const coverRef = useRef<HTMLInputElement>(null)
  const editing = !!episode

  const pickMedia = async (file: File) => {
    if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(file.type)) {
      setErrors((e) => ({ ...e, media: f.badType }))
      return
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setErrors((e) => ({ ...e, media: f.tooBig }))
      return
    }
    setErrors((e) => ({ ...e, media: "" }))
    setPercent(0)
    try {
      const [durationSec, presign] = await Promise.all([
        readDuration(file),
        requestPodcastUpload({
          kind: "media",
          filename: file.name,
          contentType: file.type,
          size: file.size,
        }),
      ])
      if (!presign.ok) {
        setErrors((e) => ({
          ...e,
          media:
            presign.error === "QUOTA_EXCEEDED"
              ? f.quota
              : (labels.manage.errors[presign.error] ?? f.uploadFailed),
        }))
        setPercent(null)
        return
      }
      await putWithProgress(
        presign.data.uploadUrl,
        file,
        presign.data.headers,
        setPercent
      )
      setMedia({
        key: presign.data.key,
        name: file.name,
        mime: file.type,
        durationSec,
      })
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, ""))
    } catch {
      setErrors((e) => ({ ...e, media: f.uploadFailed }))
    } finally {
      setPercent(null)
    }
  }

  const pickCover = async (file: File) => {
    if (
      !(ALLOWED_COVER_TYPES as readonly string[]).includes(file.type) ||
      file.size > MAX_COVER_BYTES
    ) {
      toast.error(f.badType)
      return
    }
    try {
      const presign = await requestPodcastUpload({
        kind: "cover",
        filename: file.name,
        contentType: file.type,
        size: file.size,
      })
      if (!presign.ok) throw new Error(presign.error)
      await putWithProgress(
        presign.data.uploadUrl,
        file,
        presign.data.headers,
        () => undefined
      )
      setCoverKey(presign.data.key)
      setCoverPreview(URL.createObjectURL(file))
    } catch {
      toast.error(f.uploadFailed)
    }
  }

  const submit = async () => {
    const next: Record<string, string> = {}
    if (!showId) next.show = f.required
    if (!title.trim()) next.title = f.required
    if (!editing && !media) next.media = f.needMedia
    setErrors(next)
    if (Object.keys(next).length > 0) return
    setSaving(true)
    try {
      const res = editing
        ? await updatePodcastEpisode(episode.id, {
            title,
            description: description || null,
            ...(coverKey ? { coverUrl: coverKey } : {}),
          })
        : await createPodcastEpisode({
            showId,
            title,
            description: description || null,
            mediaKey: media!.key,
            mediaType: mediaTypeOfMime(media!.mime),
            durationSec: media!.durationSec,
            coverUrl: coverKey,
            publish,
          })
      if (!res.ok) {
        toast.error(
          labels.manage.errors[res.error] ?? labels.manage.errors.UNKNOWN
        )
        return
      }
      toast.success(f.saved)
      onOpenChange(false)
    } finally {
      setSaving(false)
    }
  }

  const uploading = percent !== null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={dir}
        className="max-h-[90svh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? labels.manage.editEpisode : labels.manage.newEpisode}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>{f.show}</Label>
            <Select value={showId} onValueChange={setShowId} disabled={editing}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {shows.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.show ? (
              <p className="text-destructive text-xs">{errors.show}</p>
            ) : null}
          </div>

          {!editing ? (
            <div className="space-y-1.5">
              <Label>{f.media}</Label>
              <button
                type="button"
                disabled={uploading}
                onClick={() => mediaRef.current?.click()}
                className="hover:bg-muted/50 flex w-full items-center gap-3 rounded-lg border border-dashed p-4 text-start transition-colors"
              >
                <FileAudio className="text-muted-foreground size-6 shrink-0" />
                <span className="min-w-0 flex-1 text-sm">
                  {media ? (
                    <>
                      <span className="block truncate font-medium">
                        {media.name}
                      </span>
                      <span className="text-muted-foreground text-xs">
                        {f.uploaded} ·{" "}
                        {formatDuration(media.durationSec, lang, labels.time)}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted-foreground">{f.choose}</span>
                  )}
                </span>
                {media ? (
                  <span className="text-xs font-medium">{f.replace}</span>
                ) : null}
              </button>
              {uploading ? (
                <div className="space-y-1">
                  <Progress value={percent} />
                  <p className="text-muted-foreground text-xs">
                    {fill(f.uploading, { percent })}
                  </p>
                </div>
              ) : null}
              <p className="text-muted-foreground text-xs">{f.mediaHint}</p>
              {errors.media ? (
                <p className="text-destructive text-xs">{errors.media}</p>
              ) : null}
              <input
                ref={mediaRef}
                type="file"
                accept={ALLOWED_MEDIA_TYPES.join(",")}
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void pickMedia(file)
                  e.target.value = ""
                }}
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="ep-title">{f.title}</Label>
            <Input
              id="ep-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            {errors.title ? (
              <p className="text-destructive text-xs">{errors.title}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ep-desc">{f.description}</Label>
            <Textarea
              id="ep-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => coverRef.current?.click()}
              aria-label={f.cover}
              className="bg-muted grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border"
            >
              {coverPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverPreview}
                  alt=""
                  className="size-full object-cover"
                />
              ) : (
                <ImagePlus className="text-muted-foreground size-5" />
              )}
            </button>
            <p className="text-muted-foreground text-xs">{f.cover}</p>
            <input
              ref={coverRef}
              type="file"
              accept={ALLOWED_COVER_TYPES.join(",")}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void pickCover(file)
                e.target.value = ""
              }}
            />
          </div>

          {!editing ? (
            <div className="flex items-center justify-between rounded-lg border p-3">
              <Label htmlFor="ep-publish">{f.publishNow}</Label>
              <Switch
                id="ep-publish"
                checked={publish}
                onCheckedChange={setPublish}
              />
            </div>
          ) : null}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            {f.cancel}
          </Button>
          <Button type="button" disabled={saving || uploading} onClick={submit}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : null}
            {f.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
