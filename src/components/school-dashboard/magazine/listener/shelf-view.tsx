// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import Link from "next/link"
import { Settings2 } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"

import { fill, formatIssueDate, formatNumber } from "../format"
import type { IssueSummaryDTO, ShelfDTO } from "../types"
import { useMagazineLabels } from "../use-labels"
import { Cover } from "./cover"

export function ShelfView({
  data,
  canManage,
}: {
  data: ShelfDTO
  canManage: boolean
}) {
  const { labels, lang, dir, timeZone } = useMagazineLabels()
  const base = `/${lang}/magazine`
  const { latest, archive } = data
  const numberLabel = (n: number) =>
    fill(labels.shelf.issueNumber, { number: formatNumber(n, lang) })

  return (
    <div dir={dir} className="mx-auto w-full max-w-5xl space-y-10 pb-16">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-4xl font-extrabold tracking-tight">
          {labels.shelf.title}
        </h1>
        {canManage ? (
          <Link
            href={`${base}/manage`}
            className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm"
          >
            <Settings2 className="size-4" />
            {labels.shelf.manage}
          </Link>
        ) : null}
      </div>

      {!latest ? (
        <p className="text-muted-foreground py-16 text-center">
          {labels.shelf.empty}
        </p>
      ) : (
        <section
          aria-label={labels.shelf.latest}
          className="grid items-center gap-8 overflow-hidden rounded-2xl p-6 text-white sm:p-10 md:grid-cols-[minmax(0,18rem)_1fr]"
          style={{ backgroundColor: latest.accentColor }}
        >
          <Cover
            src={latest.coverUrl}
            accent={latest.accentColor}
            className="mx-auto max-w-xs shadow-xl md:max-w-none"
          />
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-white/20 text-white hover:bg-white/20">
                {numberLabel(latest.number)}
              </Badge>
              {!latest.isRead ? (
                <Badge className="bg-white text-black hover:bg-white">
                  {labels.shelf.new}
                </Badge>
              ) : null}
            </div>
            <h2 className="text-3xl leading-tight font-extrabold sm:text-4xl">
              {latest.title}
            </h2>
            <p className="text-white/80">
              {formatIssueDate(latest.publishedAt, lang, timeZone)}
            </p>
            <Button
              asChild
              size="lg"
              className="rounded-full bg-white text-black hover:bg-white/90"
            >
              <Link href={`${base}/${latest.id}`}>
                {latest.isRead ? labels.shelf.continue : labels.shelf.read}
              </Link>
            </Button>
          </div>
        </section>
      )}

      {archive.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-2xl font-bold tracking-tight">
            {labels.shelf.archive}
          </h2>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
            {archive.map((issue) => (
              <ArchiveCard
                key={issue.id}
                issue={issue}
                href={`${base}/${issue.id}`}
                label={numberLabel(issue.number)}
                date={formatIssueDate(issue.publishedAt, lang, timeZone)}
                unreadLabel={labels.shelf.unread}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function ArchiveCard({
  issue,
  href,
  label,
  date,
  unreadLabel,
}: {
  issue: IssueSummaryDTO
  href: string
  label: string
  date: string
  unreadLabel: string
}) {
  return (
    <Link href={href} className="group block space-y-2">
      <div className="relative">
        <Cover
          src={issue.coverUrl}
          accent={issue.accentColor}
          className="transition-transform group-hover:-translate-y-0.5"
        />
        {!issue.isRead ? (
          <span
            role="img"
            aria-label={unreadLabel}
            className="bg-primary ring-background absolute end-2 top-2 size-3.5 rounded-full ring-2"
          />
        ) : null}
      </div>
      <div>
        <p className="font-semibold">{label}</p>
        <p className="text-muted-foreground text-sm">{date}</p>
      </div>
    </Link>
  )
}
