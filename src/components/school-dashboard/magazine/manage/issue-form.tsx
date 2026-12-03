// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowDown,
  ArrowUp,
  FileText,
  ImagePlus,
  Loader2,
  Trash2,
} from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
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
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"

import {
  createMagazineIssue,
  getMagazineIssueForEdit,
  requestMagazineUpload,
  updateMagazineIssue,
} from "../actions"
import { fill } from "../format"
import {
  ALLOWED_IMAGE_TYPES,
  ALLOWED_PDF_TYPES,
  MAX_IMAGE_BYTES,
  MAX_PAGES,
  MAX_PDF_BYTES,
} from "../permissions"
import type { ManageIssueDetail } from "../types"
import { useMagazineLabels } from "../use-labels"
import { putWithProgress, readImageSize, renderPdfPages } from "./client"

interface PageDraft {
  uid: string
  imageKey: string | null
  imageUrl: string | null
  previewUrl: string | null
  width: number | null
  height: number | null
  section: string
  title: string
  summary: string
  kind: "PAGE" | "GAME"
}

interface FormState {
  number: number
  title: string
  editorLetter: string
  accentColor: string
  coverKey: string | null
  pdfKey: string | null
  pages: PageDraft[]
}

const uid = () => crypto.randomUUID()

function fromDetail(d: ManageIssueDetail): FormState {
  return {
    number: d.number,
    title: d.title,
    editorLetter: d.editorLetter ?? "",
    accentColor: d.accentColor,
    coverKey: d.coverKey,
    pdfKey: d.pdfKey,
    pages: d.pages.map((p) => ({
      uid: p.id,
      imageKey: p.imageKey,
      imageUrl: p.imageUrl,
      previewUrl: p.previewUrl,
      width: p.width,
      height: p.height,
      section: p.section ?? "",
      title: p.title ?? "",
      summary: p.summary ?? "",
      kind: p.kind,
    })),
  }
}

export function IssueFormDialog({
  open,
  onOpenChange,
  issueId,
  nextNumber,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null = a new issue. */
  issueId: string | null
  nextNumber: number
}) {
  const { labels, dir } = useMagazineLabels()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        dir={dir}
        className="max-h-[92svh] overflow-y-auto sm:max-w-3xl"
      >
        <DialogHeader>
          <DialogTitle>
            {issueId ? labels.manage.editIssue : labels.manage.newIssue}
          </DialogTitle>
        </DialogHeader>
        {open ? (
          <IssueFormBody
            issueId={issueId}
            nextNumber={nextNumber}
            onDone={() => onOpenChange(false)}
            onCancel={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function IssueFormBody({
  issueId,
  nextNumber,
  onDone,
  onCancel,
}: {
  issueId: string | null
  nextNumber: number
  onDone: () => void
  onCancel: () => void
}) {
  const { labels } = useMagazineLabels()
  const f = labels.manage.form
  // A new issue's id is chosen here so the upload keys (which contain it)
  // exist before the row does.
  const draftId = useMemo(() => issueId ?? crypto.randomUUID(), [issueId])
  const [state, setState] = useState<FormState | null>(
    issueId
      ? null
      : {
          number: nextNumber,
          title: "",
          editorLetter: "",
          accentColor: "#6b4a2f",
          coverKey: null,
          pdfKey: null,
          pages: [],
        }
  )
  const [loadFailed, setLoadFailed] = useState(false)
  const [publish, setPublish] = useState(false)
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [percent, setPercent] = useState<number | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const imagesRef = useRef<HTMLInputElement>(null)
  const pdfRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!issueId) return
    let cancelled = false
    void getMagazineIssueForEdit(issueId).then((res) => {
      if (cancelled) return
      if (res.ok) setState(fromDetail(res.data))
      else setLoadFailed(true)
    })
    return () => {
      cancelled = true
    }
  }, [issueId])

  if (loadFailed) {
    return (
      <p className="text-destructive text-sm">{labels.manage.errors.UNKNOWN}</p>
    )
  }
  if (!state) {
    return (
      <div className="grid place-items-center py-16">
        <Loader2 className="text-muted-foreground size-6 animate-spin" />
      </div>
    )
  }

  const patch = (p: Partial<FormState>) =>
    setState((s) => (s ? { ...s, ...p } : s))
  const patchPage = (id: string, p: Partial<PageDraft>) =>
    setState((s) =>
      s
        ? {
            ...s,
            pages: s.pages.map((x) => (x.uid === id ? { ...x, ...p } : x)),
          }
        : s
    )
  const addPages = (rows: PageDraft[]) =>
    setState((s) => (s ? { ...s, pages: [...s.pages, ...rows] } : s))

  const upload = async (
    blob: Blob,
    filename: string,
    contentType: string,
    kind: "page" | "pdf",
    onProgress?: (p: number) => void
  ) => {
    const presign = await requestMagazineUpload({
      issueId: draftId,
      kind,
      filename,
      contentType,
      size: blob.size,
    })
    if (!presign.ok) throw new Error(presign.error)
    await putWithProgress(
      presign.data.uploadUrl,
      blob,
      presign.data.headers,
      onProgress ?? (() => undefined)
    )
    return presign.data.key
  }

  const room = MAX_PAGES - state.pages.length

  const pickImages = async (files: File[]) => {
    const ok = files.filter(
      (file) =>
        (ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type) &&
        file.size <= MAX_IMAGE_BYTES
    )
    if (ok.length !== files.length) toast.error(f.badType)
    if (ok.length > room) toast.error(fill(f.tooMany, { max: MAX_PAGES }))
    const batch = ok.slice(0, Math.max(0, room))
    for (let i = 0; i < batch.length; i++) {
      const file = batch[i]
      setBusy(fill(f.uploading, { done: i + 1, total: batch.length }))
      setPercent(0)
      try {
        const [size, key] = await Promise.all([
          readImageSize(file),
          upload(file, file.name, file.type, "page", setPercent),
        ])
        addPages([
          {
            uid: uid(),
            imageKey: key,
            imageUrl: null,
            previewUrl: URL.createObjectURL(file),
            width: size?.width ?? null,
            height: size?.height ?? null,
            section: "",
            title: "",
            summary: "",
            kind: "PAGE",
          },
        ])
      } catch {
        toast.error(f.uploadFailed)
        break
      }
    }
    setBusy(null)
    setPercent(null)
  }

  const pickPdf = async (file: File) => {
    if (!(ALLOWED_PDF_TYPES as readonly string[]).includes(file.type)) {
      toast.error(f.badType)
      return
    }
    if (file.size > MAX_PDF_BYTES) {
      toast.error(f.tooBig)
      return
    }
    setBusy(fill(f.uploading, { done: 0, total: 1 }))
    setPercent(0)
    try {
      // The original goes up first; each rendered page follows.
      const pdfKey = await upload(file, file.name, file.type, "pdf", setPercent)
      patch({ pdfKey })
      setPercent(null)
      let added = 0
      for await (const page of renderPdfPages(file)) {
        if (state.pages.length + added >= MAX_PAGES) {
          toast.error(fill(f.tooMany, { max: MAX_PAGES }))
          break
        }
        setBusy(fill(f.rendering, { done: page.index + 1, total: page.total }))
        const key = await upload(
          page.blob,
          `page-${String(page.index + 1).padStart(3, "0")}.jpg`,
          "image/jpeg",
          "page"
        )
        addPages([
          {
            uid: uid(),
            imageKey: key,
            imageUrl: null,
            previewUrl: URL.createObjectURL(page.blob),
            width: page.width,
            height: page.height,
            section: "",
            title: "",
            summary: "",
            kind: "PAGE",
          },
        ])
        added++
      }
    } catch (e) {
      toast.error(
        e instanceof Error &&
          /^(FORBIDDEN|VALIDATION|QUOTA|NOT_FOUND|UNKNOWN)/.test(e.message)
          ? f.uploadFailed
          : f.pdfFailed
      )
    }
    setBusy(null)
    setPercent(null)
  }

  const move = (index: number, delta: -1 | 1) =>
    setState((s) => {
      if (!s) return s
      const to = index + delta
      if (to < 0 || to >= s.pages.length) return s
      const pages = [...s.pages]
      ;[pages[index], pages[to]] = [pages[to], pages[index]]
      return { ...s, pages }
    })

  const remove = (id: string) =>
    setState((s) => {
      if (!s) return s
      const gone = s.pages.find((p) => p.uid === id)
      return {
        ...s,
        pages: s.pages.filter((p) => p.uid !== id),
        coverKey:
          gone?.imageKey && gone.imageKey === s.coverKey ? null : s.coverKey,
      }
    })

  const submit = async () => {
    const next: Record<string, string> = {}
    if (!state.title.trim()) next.title = f.required
    if (!Number.isInteger(state.number) || state.number < 1)
      next.number = f.required
    if (publish && state.pages.length === 0) next.pages = f.needPages
    setErrors(next)
    if (Object.keys(next).length > 0) return
    if (busy) {
      toast.error(f.busy)
      return
    }
    setSaving(true)
    try {
      const body = {
        number: state.number,
        title: state.title,
        editorLetter: state.editorLetter || null,
        accentColor: state.accentColor,
        coverKey: state.coverKey,
        pdfKey: state.pdfKey,
        pages: state.pages.map((p, order) => ({
          imageKey: p.imageKey,
          imageUrl: p.imageKey ? null : p.imageUrl,
          width: p.width,
          height: p.height,
          section: p.section || null,
          title: p.title || null,
          summary: p.summary || null,
          kind: p.kind,
          order,
        })),
      }
      const res = issueId
        ? await updateMagazineIssue(issueId, body)
        : await createMagazineIssue({ ...body, id: draftId, publish })
      if (!res.ok) {
        const message =
          res.message === "number"
            ? f.numberTaken
            : res.message === "pages"
              ? f.needPages
              : (labels.manage.errors[res.error] ??
                labels.manage.errors.UNKNOWN)
        toast.error(message)
        return
      }
      toast.success(f.saved)
      onDone()
    } finally {
      setSaving(false)
    }
  }

  const coverKey = state.coverKey ?? state.pages[0]?.imageKey ?? null

  return (
    <>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[8rem_1fr_6rem]">
          <div className="space-y-1.5">
            <Label htmlFor="mag-number">{f.number}</Label>
            <Input
              id="mag-number"
              type="number"
              min={1}
              value={state.number}
              onChange={(e) => patch({ number: Number(e.target.value) })}
            />
            {errors.number ? (
              <p className="text-destructive text-xs">{errors.number}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mag-title">{f.title}</Label>
            <Input
              id="mag-title"
              value={state.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
            {errors.title ? (
              <p className="text-destructive text-xs">{errors.title}</p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="mag-accent">{f.accentColor}</Label>
            <Input
              id="mag-accent"
              type="color"
              value={state.accentColor}
              onChange={(e) => patch({ accentColor: e.target.value })}
              className="h-9 p-1"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="mag-letter">{f.editorLetter}</Label>
          <Textarea
            id="mag-letter"
            rows={4}
            value={state.editorLetter}
            onChange={(e) => patch({ editorLetter: e.target.value })}
          />
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Label className="me-auto">{f.pages}</Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!!busy || room <= 0}
              onClick={() => imagesRef.current?.click()}
            >
              <ImagePlus className="size-4" />
              {f.addImages}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!!busy || room <= 0}
              onClick={() => pdfRef.current?.click()}
            >
              <FileText className="size-4" />
              {f.addPdf}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">{f.sourceHint}</p>
          {state.pdfKey ? (
            <p className="text-muted-foreground flex items-center gap-2 text-xs">
              <FileText className="size-3.5" />
              {f.originalPdf}
              <button
                type="button"
                className="text-destructive underline"
                onClick={() => patch({ pdfKey: null })}
              >
                {f.removePdf}
              </button>
            </p>
          ) : null}
          {busy ? (
            <div className="space-y-1">
              {percent !== null ? <Progress value={percent} /> : null}
              <p className="text-muted-foreground text-xs">{busy}</p>
            </div>
          ) : null}
          {errors.pages ? (
            <p className="text-destructive text-xs">{errors.pages}</p>
          ) : null}
          <input
            ref={imagesRef}
            type="file"
            multiple
            accept={ALLOWED_IMAGE_TYPES.join(",")}
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ""
              if (files.length) void pickImages(files)
            }}
          />
          <input
            ref={pdfRef}
            type="file"
            accept="application/pdf"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) void pickPdf(file)
            }}
          />

          {state.pages.length === 0 ? (
            <p className="text-muted-foreground rounded-xl border border-dashed p-6 text-center text-sm">
              {f.noPages}
            </p>
          ) : (
            <ol className="space-y-3">
              {state.pages.map((p, i) => (
                <li
                  key={p.uid}
                  className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row"
                >
                  <div className="flex shrink-0 items-start gap-2 sm:w-28 sm:flex-col">
                    <div className="bg-muted aspect-[3/4] w-20 overflow-hidden rounded-lg sm:w-full">
                      {p.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.previewUrl}
                          alt=""
                          className="size-full object-cover"
                        />
                      ) : null}
                    </div>
                    {p.imageKey && p.imageKey === coverKey ? (
                      <Badge variant="secondary">{f.isCover}</Badge>
                    ) : p.imageKey ? (
                      <button
                        type="button"
                        className="text-muted-foreground hover:text-foreground text-xs underline"
                        onClick={() => patch({ coverKey: p.imageKey })}
                      >
                        {f.useAsCover}
                      </button>
                    ) : null}
                  </div>
                  <div className="grid flex-1 gap-3">
                    <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                      <Input
                        aria-label={f.section}
                        placeholder={f.section}
                        value={p.section}
                        onChange={(e) =>
                          patchPage(p.uid, { section: e.target.value })
                        }
                      />
                      <Input
                        aria-label={f.pageTitle}
                        placeholder={f.pageTitle}
                        value={p.title}
                        onChange={(e) =>
                          patchPage(p.uid, { title: e.target.value })
                        }
                      />
                    </div>
                    <Textarea
                      aria-label={f.summary}
                      placeholder={f.summary}
                      rows={2}
                      value={p.summary}
                      onChange={(e) =>
                        patchPage(p.uid, { summary: e.target.value })
                      }
                    />
                    <div className="flex items-center gap-2">
                      <Switch
                        id={`game-${p.uid}`}
                        checked={p.kind === "GAME"}
                        onCheckedChange={(on) =>
                          patchPage(p.uid, { kind: on ? "GAME" : "PAGE" })
                        }
                      />
                      <Label htmlFor={`game-${p.uid}`} className="me-auto">
                        {f.isGame}
                      </Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={f.moveUp}
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={f.moveDown}
                        disabled={i === state.pages.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={f.remove}
                        onClick={() => remove(p.uid)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>

        {!issueId ? (
          <div className="flex items-center justify-between rounded-lg border p-3">
            <Label htmlFor="mag-publish">{f.publishNow}</Label>
            <Switch
              id="mag-publish"
              checked={publish}
              onCheckedChange={setPublish}
            />
          </div>
        ) : null}
      </div>

      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>
          {f.cancel}
        </Button>
        <Button type="button" disabled={saving || !!busy} onClick={submit}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          {f.save}
        </Button>
      </DialogFooter>
    </>
  )
}
