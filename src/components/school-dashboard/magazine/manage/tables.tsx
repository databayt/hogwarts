// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useState, useTransition } from "react"
import Link from "next/link"
import { ExternalLink, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react"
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

import { deleteMagazineIssue, publishMagazineIssue } from "../actions"
import { formatIssueDate, formatNumber } from "../format"
import type { ManageIssueRow } from "../types"
import { useMagazineLabels } from "../use-labels"
import { IssueFormDialog } from "./issue-form"

export function ManageIssues({
  issues,
  nextNumber,
}: {
  issues: ManageIssueRow[]
  nextNumber: number
}) {
  const { labels, lang, dir, timeZone } = useMagazineLabels()
  const t = labels.manage
  const [pending, start] = useTransition()
  const [form, setForm] = useState<{ open: boolean; issueId: string | null }>({
    open: false,
    issueId: null,
  })

  const run = (
    fn: () => Promise<{ ok: boolean; error?: string; message?: string }>,
    success: string
  ) =>
    start(async () => {
      const res = await fn()
      if (res.ok) toast.success(success)
      else
        toast.error(
          res.message === "pages"
            ? t.form.needPages
            : (t.errors[res.error as keyof typeof t.errors] ?? t.errors.UNKNOWN)
        )
    })

  return (
    <div dir={dir} className="mx-auto w-full max-w-5xl space-y-6 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight">{t.title}</h1>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link href={`/${lang}/magazine`}>{t.view}</Link>
          </Button>
          <Button onClick={() => setForm({ open: true, issueId: null })}>
            <Plus className="size-4" />
            {t.newIssue}
          </Button>
        </div>
      </div>

      {issues.length === 0 ? (
        <p className="text-muted-foreground py-12 text-center">{t.empty}</p>
      ) : (
        <div className="rounded-2xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.columns.number}</TableHead>
                <TableHead>{t.columns.title}</TableHead>
                <TableHead>{t.columns.status}</TableHead>
                <TableHead>{t.columns.pages}</TableHead>
                <TableHead>{t.columns.published}</TableHead>
                <TableHead className="text-end">{t.columns.actions}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {issues.map((issue) => (
                <TableRow key={issue.id}>
                  <TableCell className="font-semibold">
                    {formatNumber(issue.number, lang)}
                  </TableCell>
                  <TableCell className="max-w-64 truncate">
                    {issue.title}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        issue.status === "PUBLISHED" ? "default" : "secondary"
                      }
                    >
                      {t.status[issue.status]}
                    </Badge>
                  </TableCell>
                  <TableCell>{formatNumber(issue.pageCount, lang)}</TableCell>
                  <TableCell>
                    {formatIssueDate(issue.publishedAt, lang, timeZone)}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {issue.status === "PUBLISHED" ? (
                        <Button
                          asChild
                          variant="ghost"
                          size="icon"
                          aria-label={t.actions.open}
                        >
                          <Link href={`/${lang}/magazine/${issue.id}`}>
                            <ExternalLink className="size-4" />
                          </Link>
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t.actions.edit}
                        onClick={() =>
                          setForm({ open: true, issueId: issue.id })
                        }
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={pending}
                        aria-label={
                          issue.status === "PUBLISHED"
                            ? t.actions.unpublish
                            : t.actions.publish
                        }
                        onClick={() => {
                          const publish = issue.status !== "PUBLISHED"
                          if (
                            publish &&
                            !window.confirm(t.actions.confirmPublish)
                          )
                            return
                          run(
                            () => publishMagazineIssue(issue.id, publish),
                            publish ? t.form.published : t.form.saved
                          )
                        }}
                      >
                        {issue.status === "PUBLISHED" ? (
                          <EyeOff className="size-4" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={pending}
                        aria-label={t.actions.delete}
                        onClick={() => {
                          if (!window.confirm(t.actions.confirmDelete)) return
                          run(
                            () => deleteMagazineIssue(issue.id),
                            t.form.deleted
                          )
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
        </div>
      )}

      {form.open ? (
        <IssueFormDialog
          key={form.issueId ?? "new"}
          open
          onOpenChange={(open) => setForm((s) => ({ ...s, open }))}
          issueId={form.issueId}
          nextNumber={nextNumber}
        />
      ) : null}
    </div>
  )
}
