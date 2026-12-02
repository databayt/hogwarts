// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useRef, useState } from "react"
import { ImagePlus, Loader2 } from "lucide-react"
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
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

import {
  createPodcastShow,
  requestPodcastUpload,
  updatePodcastShow,
} from "../actions"
import { ALLOWED_COVER_TYPES, MAX_COVER_BYTES } from "../permissions"
import type { ManageShowRow } from "../types"
import { usePodcastLabels } from "../use-labels"
import { accentFromImage, putWithProgress } from "./client"

interface FormState {
  title: string
  author: string
  description: string
  category: string
  cadence: string
  accentColor: string
  published: boolean
  order: number
  // a storage key (new upload), or the current cover to keep
  coverKey: string | null
}

const blank: FormState = {
  title: "",
  author: "",
  description: "",
  category: "",
  cadence: "",
  accentColor: "#6b4a2f",
  published: true,
  order: 0,
  coverKey: null,
}

function fromRow(row: ManageShowRow): FormState {
  return {
    title: row.title,
    author: row.author,
    description: row.description ?? "",
    category: row.category ?? "",
    cadence: row.cadence ?? "",
    accentColor: row.accentColor,
    published: row.published,
    order: row.order,
    coverKey: null,
  }
}

export function ShowFormDialog({
  open,
  onOpenChange,
  show,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  show: ManageShowRow | null
}) {
  const { labels, dir } = usePodcastLabels()
  const f = labels.manage.form
  const [state, setState] = useState<FormState>(() =>
    show ? fromRow(show) : blank
  )
  const [coverPreview, setCoverPreview] = useState<string | null>(
    show?.coverUrl ?? null
  )
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const fileRef = useRef<HTMLInputElement>(null)

  const patch = (p: Partial<FormState>) => setState((s) => ({ ...s, ...p }))

  const pickCover = async (file: File) => {
    if (!(ALLOWED_COVER_TYPES as readonly string[]).includes(file.type)) {
      setErrors((e) => ({ ...e, cover: f.badType }))
      return
    }
    if (file.size > MAX_COVER_BYTES) {
      setErrors((e) => ({ ...e, cover: f.tooBig }))
      return
    }
    setErrors((e) => ({ ...e, cover: "" }))
    setUploading(true)
    setProgress(0)
    try {
      const [accent, presign] = await Promise.all([
        accentFromImage(file),
        requestPodcastUpload({
          kind: "cover",
          filename: file.name,
          contentType: file.type,
          size: file.size,
        }),
      ])
      if (!presign.ok) throw new Error(presign.error)
      await putWithProgress(
        presign.data.uploadUrl,
        file,
        presign.data.headers,
        setProgress
      )
      setCoverPreview(URL.createObjectURL(file))
      patch({
        coverKey: presign.data.key,
        ...(accent ? { accentColor: accent } : {}),
      })
    } catch {
      toast.error(f.uploadFailed)
    } finally {
      setUploading(false)
    }
  }

  const submit = async () => {
    const next: Record<string, string> = {}
    if (!state.title.trim()) next.title = f.required
    if (!state.author.trim()) next.author = f.required
    setErrors(next)
    if (Object.keys(next).length > 0) return
    setSaving(true)
    try {
      const payload = {
        title: state.title,
        author: state.author,
        description: state.description || null,
        category: state.category || null,
        cadence: state.cadence || null,
        accentColor: state.accentColor,
        published: state.published,
        order: state.order,
        ...(state.coverKey ? { coverUrl: state.coverKey } : {}),
      }
      const res = show
        ? await updatePodcastShow(show.id, payload)
        : await createPodcastShow(payload)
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

  const field = (
    id: keyof FormState & string,
    label: string,
    input: React.ReactNode
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={`show-${id}`}>{label}</Label>
      {input}
      {errors[id] ? (
        <p className="text-destructive text-xs">{errors[id]}</p>
      ) : null}
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={dir}
        className="max-h-[90svh] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle>
            {show ? labels.manage.editShow : labels.manage.newShow}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="bg-muted relative grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl border"
              style={{ background: state.accentColor }}
              aria-label={f.cover}
            >
              {coverPreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverPreview}
                  alt=""
                  className="size-full object-cover"
                />
              ) : (
                <ImagePlus className="size-7 text-white/80" />
              )}
              {uploading ? (
                <span className="absolute inset-0 grid place-items-center bg-black/50 text-xs font-semibold text-white">
                  {progress}%
                </span>
              ) : null}
            </button>
            <div className="min-w-0 flex-1 space-y-1">
              <Label>{f.cover}</Label>
              <p className="text-muted-foreground text-xs">{f.coverHint}</p>
              {errors.cover ? (
                <p className="text-destructive text-xs">{errors.cover}</p>
              ) : null}
              <input
                ref={fileRef}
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
          </div>

          {field(
            "title",
            f.title,
            <Input
              id="show-title"
              value={state.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          )}
          {field(
            "author",
            f.author,
            <Input
              id="show-author"
              value={state.author}
              onChange={(e) => patch({ author: e.target.value })}
            />
          )}
          {field(
            "description",
            f.description,
            <Textarea
              id="show-description"
              rows={3}
              value={state.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          )}
          <div className="grid grid-cols-2 gap-3">
            {field(
              "category",
              f.category,
              <Input
                id="show-category"
                value={state.category}
                onChange={(e) => patch({ category: e.target.value })}
              />
            )}
            {field(
              "cadence",
              f.cadence,
              <Input
                id="show-cadence"
                value={state.cadence}
                onChange={(e) => patch({ cadence: e.target.value })}
              />
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            {field(
              "accentColor",
              f.accentColor,
              <div className="flex items-center gap-2">
                <input
                  id="show-accentColor"
                  type="color"
                  value={state.accentColor}
                  onChange={(e) => patch({ accentColor: e.target.value })}
                  className="h-9 w-12 cursor-pointer rounded border"
                />
                <Input
                  dir="ltr"
                  value={state.accentColor}
                  onChange={(e) => patch({ accentColor: e.target.value })}
                  className="font-mono"
                />
              </div>
            )}
            {field(
              "order",
              f.order,
              <Input
                id="show-order"
                type="number"
                min={0}
                value={state.order}
                onChange={(e) => patch({ order: Number(e.target.value) || 0 })}
              />
            )}
          </div>
          <div className="flex items-center justify-between rounded-lg border p-3">
            <Label htmlFor="show-published">{f.published}</Label>
            <Switch
              id="show-published"
              checked={state.published}
              onCheckedChange={(v) => patch({ published: v })}
            />
          </div>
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
