// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useSyncExternalStore } from "react"
import Link from "next/link"
import { ChevronLeft, Gamepad2 } from "lucide-react"
import { createPortal } from "react-dom"

import { Button } from "@/components/ui/button"

import { fill, formatIssueDate, formatNumber } from "../format"
import { issueStats } from "../pages"
import type { IssueDetailDTO, IssuePageDTO } from "../types"
import { useMagazineLabels } from "../use-labels"
import { Cover } from "./cover"
import { IssueActions } from "./issue-actions"

/**
 * Printing: the sheets live in a portal on <body>, and every other child of
 * <body> is removed from the print layout (`visibility: hidden` would keep its
 * height and print blank sheets). One image per sheet; the images are NOT lazy
 * (a lazy image that was never scrolled to prints blank).
 */
const PRINT_CSS = `
@media print {
  @page { margin: 0; }
  body > *:not(#magazine-print) { display: none !important; }
  #magazine-print { display: block !important; }
  #magazine-print img {
    display: block; width: 100%; height: 100vh; object-fit: contain;
    break-after: page; page-break-after: always;
  }
  #magazine-print img:last-child { break-after: auto; page-break-after: auto; }
}
`

export function IssueView({ issue }: { issue: IssueDetailDTO }) {
  const { labels, lang, dir, isRTL, timeZone } = useMagazineLabels()
  const base = `/${lang}/magazine`
  const stats = issueStats(issue.pages)
  const n = (v: number) => formatNumber(v, lang)

  const tiles = [
    // The school's own magazine colours its stat tiles yellow, blue, green.
    {
      value: stats.pageCount,
      label: labels.issue.stats.pages,
      tone: "bg-amber-300",
    },
    {
      value: stats.gameCount,
      label: labels.issue.stats.games,
      tone: "bg-sky-300",
    },
    {
      value: stats.sectionCount,
      label: labels.issue.stats.sections,
      tone: "bg-lime-300",
    },
  ]

  return (
    <div dir={dir} className="mx-auto w-full max-w-5xl space-y-10 pb-16">
      <style>{PRINT_CSS}</style>

      <div className="print:hidden">
        <Link
          href={base}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        >
          <ChevronLeft className={isRTL ? "size-4 rotate-180" : "size-4"} />
          {labels.issue.back}
        </Link>
      </div>

      <section
        className="grid items-center gap-8 overflow-hidden rounded-2xl p-6 text-white sm:p-10 md:grid-cols-[minmax(0,16rem)_1fr] print:hidden"
        style={{ backgroundColor: issue.accentColor }}
      >
        <Cover
          src={issue.coverUrl}
          accent={issue.accentColor}
          className="mx-auto max-w-[14rem] shadow-xl md:max-w-none"
        />
        <div className="space-y-4">
          <p className="text-sm font-medium text-white/80">
            {fill(labels.shelf.issueNumber, { number: n(issue.number) })}
            {" · "}
            {formatIssueDate(issue.publishedAt, lang, timeZone)}
          </p>
          <h1 className="text-3xl leading-tight font-extrabold sm:text-4xl">
            {issue.title}
          </h1>
          {issue.pages.length > 0 ? (
            <Button
              asChild
              size="lg"
              className="rounded-full bg-white text-black hover:bg-white/90"
            >
              <Link
                href={`${base}/${issue.id}/${
                  issue.lastPage !== null
                    ? Math.min(issue.lastPage, issue.pages.length - 1) + 1
                    : 1
                }`}
              >
                {issue.isRead ? labels.shelf.continue : labels.shelf.read}
              </Link>
            </Button>
          ) : null}
        </div>
      </section>

      <div className="grid grid-cols-3 gap-3 sm:gap-5 print:hidden">
        {tiles.map((t) => (
          <div
            key={t.label}
            className={`${t.tone} rounded-2xl p-4 text-center text-neutral-900 sm:p-6`}
          >
            <p className="text-3xl font-extrabold sm:text-5xl">{n(t.value)}</p>
            <p className="mt-1 text-xs font-medium text-neutral-800 sm:text-sm">
              {t.label}
            </p>
          </div>
        ))}
      </div>

      <section className="space-y-5 print:hidden">
        <h2 className="text-3xl font-extrabold tracking-tight">
          {labels.issue.explore}
        </h2>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {issue.pages.map((page) => (
            <PageCard
              key={page.id}
              page={page}
              href={`${base}/${issue.id}/${page.order + 1}`}
              fallbackTitle={fill(labels.issue.pageLabel, {
                n: n(page.order + 1),
              })}
              viewLabel={labels.issue.viewPage}
              gameLabel={labels.issue.game}
              accent={issue.accentColor}
            />
          ))}
        </div>
      </section>

      {issue.editorLetter ? (
        <section className="bg-foreground text-background space-y-3 rounded-2xl p-6 sm:p-8 print:hidden">
          <h2 className="text-2xl font-extrabold">{labels.issue.letter}</h2>
          <p className="leading-8 whitespace-pre-line opacity-90">
            {issue.editorLetter}
          </p>
        </section>
      ) : null}

      <section className="bg-card space-y-4 rounded-2xl border p-6 sm:p-8 print:hidden">
        <h2 className="text-2xl font-extrabold">{labels.issue.howTo.title}</h2>
        <ol className="space-y-3">
          {labels.issue.howTo.steps.map((step, i) => (
            <li key={i} className="flex items-start gap-3">
              <span
                className="grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold text-white"
                style={{ backgroundColor: issue.accentColor }}
              >
                {n(i + 1)}
              </span>
              <span className="text-muted-foreground">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <IssueActions
        issueId={issue.id}
        title={issue.title}
        pdfUrl={issue.pdfUrl}
      />

      <PrintSheets pages={issue.pages} />
    </div>
  )
}

function PageCard({
  page,
  href,
  fallbackTitle,
  viewLabel,
  gameLabel,
  accent,
}: {
  page: IssuePageDTO
  href: string
  fallbackTitle: string
  viewLabel: string
  gameLabel: string
  accent: string
}) {
  return (
    <article className="bg-card flex flex-col overflow-hidden rounded-2xl border shadow-sm">
      <Link href={href} className="relative block aspect-[4/3] overflow-hidden">
        <div className="bg-muted size-full" style={{ backgroundColor: accent }}>
          {page.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={page.imageUrl}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-cover object-top"
            />
          ) : null}
        </div>
        <div className="absolute start-3 top-3 flex gap-1.5">
          {page.section ? (
            <span className="bg-background/90 rounded-full px-3 py-1 text-xs font-semibold backdrop-blur">
              {page.section}
            </span>
          ) : null}
          {page.kind === "GAME" ? (
            <span className="bg-background/90 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold backdrop-blur">
              <Gamepad2 className="size-3.5" aria-hidden />
              {gameLabel}
            </span>
          ) : null}
        </div>
      </Link>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <h3 className="line-clamp-2 text-lg leading-snug font-bold">
          {page.title || fallbackTitle}
        </h3>
        {page.summary ? (
          <p className="text-muted-foreground line-clamp-2 text-sm leading-6">
            {page.summary}
          </p>
        ) : null}
        <div className="mt-auto pt-1">
          <Button
            asChild
            size="sm"
            className="bg-foreground text-background hover:bg-foreground/90 rounded-full px-5"
          >
            <Link href={href}>{viewLabel}</Link>
          </Button>
        </div>
      </div>
    </article>
  )
}

const subscribe = () => () => undefined

/** The print sheets, portalled to <body> once mounted (never on the server). */
function PrintSheets({ pages }: { pages: IssuePageDTO[] }) {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )
  if (!mounted) return null
  return createPortal(
    <div id="magazine-print" className="hidden">
      {pages.map((page) =>
        page.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={page.id}
            src={page.imageUrl}
            alt=""
            loading="eager"
            decoding="sync"
          />
        ) : null
      )}
    </div>,
    document.body
  )
}
