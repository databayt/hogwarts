// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { Eye, EyeOff, Pencil, Plus, Radio, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

import {
  deletePodcastEpisode,
  deletePodcastShow,
  publishPodcastEpisode,
  updatePodcastShow,
} from "../actions"
import { formatDuration } from "../format"
import type { ManageEpisodeRow, ManageShowRow } from "../types"
import { usePodcastLabels } from "../use-labels"
import { EpisodeFormDialog } from "./episode-form"
import { ShowFormDialog } from "./show-form"

function useRun() {
  const { labels } = usePodcastLabels()
  const [pending, start] = useTransition()
  const run = (
    fn: () => Promise<{ ok: boolean; error?: string }>,
    success: string
  ) =>
    start(async () => {
      const res = await fn()
      if (res.ok) toast.success(success)
      else
        toast.error(
          labels.manage.errors[
            res.error as keyof typeof labels.manage.errors
          ] ?? labels.manage.errors.UNKNOWN
        )
    })
  return { run, pending }
}

function Tabs({ active }: { active: "shows" | "episodes" }) {
  const { labels, lang } = usePodcastLabels()
  const base = `/${lang}/podcast/manage`
  const item = (href: string, on: boolean, text: string) => (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={
        on
          ? "border-primary text-foreground border-b-2 px-1 pb-2 text-sm font-semibold"
          : "text-muted-foreground hover:text-foreground px-1 pb-2 text-sm"
      }
    >
      {text}
    </Link>
  )
  return (
    <div className="flex items-end justify-between border-b">
      <div className="flex gap-6">
        {item(base, active === "shows", labels.manage.shows)}
        {item(
          `${base}/episodes`,
          active === "episodes",
          labels.manage.episodes
        )}
      </div>
      <Link
        href={`/${lang}/podcast`}
        className="text-muted-foreground hover:text-foreground mb-2 inline-flex items-center gap-1.5 text-xs"
      >
        <Radio className="size-3.5" />
        {labels.manage.view}
      </Link>
    </div>
  )
}

export function ManageShows({ shows }: { shows: ManageShowRow[] }) {
  const { labels, lang, dir } = usePodcastLabels()
  const m = labels.manage
  const { run, pending } = useRun()
  const [editing, setEditing] = useState<ManageShowRow | null>(null)
  const [open, setOpen] = useState(false)

  return (
    <div dir={dir} className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{m.title}</h1>
        <Button
          onClick={() => {
            setEditing(null)
            setOpen(true)
          }}
        >
          <Plus className="size-4" />
          {m.newShow}
        </Button>
      </div>
      <Tabs active="shows" />

      {shows.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center">{m.empty}</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{m.columns.title}</TableHead>
              <TableHead>{m.columns.author}</TableHead>
              <TableHead>{m.columns.episodes}</TableHead>
              <TableHead>{m.columns.followers}</TableHead>
              <TableHead>{m.columns.published}</TableHead>
              <TableHead className="text-end">{m.columns.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shows.map((s) => (
              <TableRow key={s.id}>
                <TableCell>
                  <Link
                    href={`/${lang}/podcast/${s.id}`}
                    className="flex items-center gap-3 font-medium"
                  >
                    <span
                      className="size-3 shrink-0 rounded-full"
                      style={{ background: s.accentColor }}
                      aria-hidden
                    />
                    {s.title}
                  </Link>
                </TableCell>
                <TableCell>{s.author}</TableCell>
                <TableCell>{s.episodeCount}</TableCell>
                <TableCell>{s.followerCount}</TableCell>
                <TableCell>
                  <Badge variant={s.published ? "default" : "secondary"}>
                    {s.published ? m.status.visible : m.status.hidden}
                  </Badge>
                </TableCell>
                <TableCell className="text-end">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={pending}
                      aria-label={
                        s.published ? m.status.hidden : m.status.visible
                      }
                      onClick={() =>
                        run(
                          () =>
                            updatePodcastShow(s.id, {
                              published: !s.published,
                            }),
                          m.form.saved
                        )
                      }
                    >
                      {s.published ? (
                        <EyeOff className="size-4" />
                      ) : (
                        <Eye className="size-4" />
                      )}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={m.actions.edit}
                      onClick={() => {
                        setEditing(s)
                        setOpen(true)
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={pending}
                      aria-label={m.actions.delete}
                      onClick={() => {
                        if (window.confirm(m.actions.confirmDeleteShow))
                          run(() => deletePodcastShow(s.id), m.form.deleted)
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {open ? (
        <ShowFormDialog
          key={editing?.id ?? "new"}
          open={open}
          onOpenChange={setOpen}
          show={editing}
        />
      ) : null}
    </div>
  )
}

export function ManageEpisodes({
  shows,
  episodes,
}: {
  shows: ManageShowRow[]
  episodes: ManageEpisodeRow[]
}) {
  const { labels, lang, dir } = usePodcastLabels()
  const m = labels.manage
  const { run, pending } = useRun()
  const [editing, setEditing] = useState<ManageEpisodeRow | null>(null)
  const [open, setOpen] = useState(false)
  const bytes = (n: number | null) =>
    n === null ? "" : `${(n / (1024 * 1024)).toFixed(1)} MB`

  return (
    <div dir={dir} className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{m.title}</h1>
        <Button
          disabled={shows.length === 0}
          title={shows.length === 0 ? m.needShow : undefined}
          onClick={() => {
            setEditing(null)
            setOpen(true)
          }}
        >
          <Plus className="size-4" />
          {m.newEpisode}
        </Button>
      </div>
      <Tabs active="episodes" />

      {episodes.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center">
          {shows.length === 0 ? m.needShow : m.empty}
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{m.columns.title}</TableHead>
              <TableHead>{m.columns.show}</TableHead>
              <TableHead>{m.columns.duration}</TableHead>
              <TableHead>{m.columns.size}</TableHead>
              <TableHead>{m.columns.status}</TableHead>
              <TableHead className="text-end">{m.columns.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {episodes.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="max-w-64 truncate font-medium">
                  <Link href={`/${lang}/podcast/episode/${e.id}`}>
                    {e.title}
                  </Link>
                </TableCell>
                <TableCell>{e.showTitle}</TableCell>
                <TableCell className="tabular-nums">
                  {formatDuration(e.durationSec, lang, labels.time)}
                </TableCell>
                <TableCell className="tabular-nums" dir="ltr">
                  {bytes(e.sizeBytes)}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={e.status === "PUBLISHED" ? "default" : "secondary"}
                  >
                    {m.status[e.status]}
                  </Badge>
                </TableCell>
                <TableCell className="text-end">
                  <div className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={pending}
                      onClick={() =>
                        run(
                          () =>
                            publishPodcastEpisode(
                              e.id,
                              e.status !== "PUBLISHED"
                            ),
                          m.form.saved
                        )
                      }
                    >
                      {e.status === "PUBLISHED"
                        ? m.actions.unpublish
                        : m.actions.publish}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={m.actions.edit}
                      onClick={() => {
                        setEditing(e)
                        setOpen(true)
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={pending}
                      aria-label={m.actions.delete}
                      onClick={() => {
                        if (window.confirm(m.actions.confirmDelete))
                          run(() => deletePodcastEpisode(e.id), m.form.deleted)
                      }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {open ? (
        <EpisodeFormDialog
          key={editing?.id ?? "new"}
          open={open}
          onOpenChange={setOpen}
          shows={shows}
          episode={editing}
        />
      ) : null}
    </div>
  )
}
