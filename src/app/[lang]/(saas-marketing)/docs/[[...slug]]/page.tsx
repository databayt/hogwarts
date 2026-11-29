// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Suspense } from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { mdxComponents } from "@/mdx-components"
import fm from "front-matter"
import { findNeighbour } from "fumadocs-core/page-tree"
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react"
import z from "zod"

import { LIVE_ROOT_DOMAIN, mainHostFor } from "@/lib/root-domain"
import { docsArabicSource, docsSource } from "@/lib/source"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { DocsCopyPage } from "@/components/docs/docs-copy-page"
import { LatestAnswers } from "@/components/docs/latest-answers"
import { DocsTableOfContents } from "@/components/docs/toc"
import type { Locale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"

// Statically generated at build (restored on Vercel Pro). Every docs page is
// pre-rendered per locale via generateStaticParams; code blocks are highlighted
// at build time by rehype-pretty-code/shiki (see `source.config.ts` +
// `src/mdx-components.tsx`). Previously force-dynamic to dodge the Hobby 45-min
// page-data build ceiling.
export const runtime = "nodejs"

// Pages stay static; each regenerates at most once a minute so the support
// pages' "Latest answers" strip (live entries, no deploy) stays current.
export const revalidate = 60

// Static pages have no request host: canonical URLs use the live platform.
const ORIGIN = `https://${mainHostFor(LIVE_ROOT_DOMAIN)}`

/**
 * The page for a locale. Arabic falls back to the English page while its
 * translation is missing, so a link from an Arabic page never 404s; the
 * page renders LTR under a "not translated yet" notice.
 */
function resolvePage(lang: string, slug: string[] | undefined) {
  if (lang === "ar") {
    const page = docsArabicSource.getPage(slug)
    if (page) return { page, source: docsArabicSource, fallback: false }
    const english = docsSource.getPage(slug)
    if (english) return { page: english, source: docsSource, fallback: true }
    return null
  }
  const page = docsSource.getPage(slug)
  return page ? { page, source: docsSource, fallback: false } : null
}

// Every guide is prerendered above, so an unknown slug is a 404 — not an
// on-demand render, which fails inside the container (a bare 500).
export const dynamicParams = false

export function generateStaticParams({ params }: { params: { lang: string } }) {
  const slugs = new Map(
    docsSource.getPages().map((page) => [page.slugs.join("/"), page.slugs])
  )
  if (params.lang === "ar") {
    for (const page of docsArabicSource.getPages())
      slugs.set(page.slugs.join("/"), page.slugs)
  }
  return [...slugs.values()].map((slug) => ({ slug }))
}

export async function generateMetadata(props: {
  params: Promise<{ slug?: string[]; lang: string }>
}): Promise<Metadata> {
  const params = await props.params
  const resolved = resolvePage(params.lang, params.slug)

  if (!resolved) {
    notFound()
  }

  const doc = resolved.page.data

  if (!doc.title || !doc.description) {
    notFound()
  }

  return {
    title: doc.title,
    description: doc.description,
    openGraph: {
      title: doc.title,
      description: doc.description,
      type: "article",
      url: `${ORIGIN}/${params.lang}${resolved.page.url}`,
    },
  }
}

export default async function DocsPage(props: {
  params: Promise<{ slug?: string[]; lang: string }>
}) {
  const params = await props.params
  const resolved = resolvePage(params.lang, params.slug)
  const dictionary = await getDictionary(params.lang as Locale)

  if (!resolved) {
    notFound()
  }
  const { page, source, fallback } = resolved

  const doc = page.data
  const MDX = doc.body
  const neighbours = findNeighbour(source.pageTree, page.url)

  const raw = (await (page.data as any).exports?.getText?.("raw")) || ""
  const pageUrl = `${ORIGIN}/${params.lang}${page.url}`

  const { attributes } = fm(raw)
  const { links } = z
    .object({
      links: z
        .object({
          doc: z.string().optional(),
          api: z.string().optional(),
        })
        .optional(),
    })
    .parse(attributes || {})

  return (
    <div className="flex items-stretch text-lg xl:w-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="h-(--top-spacing) shrink-0" />
        <div className="text-foreground docs-article mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col gap-8 py-6 lg:py-8">
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-2">
              <div className="flex items-start justify-between">
                <h1 className="scroll-m-24 text-[2rem] font-semibold tracking-tight md:text-[2.5rem]">
                  {doc.title}
                </h1>
                <div className="docs-nav bg-background/80 border-border/50 fixed inset-x-0 bottom-0 isolate z-50 flex items-center gap-2 border-t px-6 py-4 backdrop-blur-sm sm:static sm:z-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:pt-1.5 sm:backdrop-blur-none">
                  <DocsCopyPage
                    page={raw}
                    url={pageUrl}
                    dictionary={{ docs: dictionary.docs }}
                  />
                  {neighbours.previous && (
                    <Button
                      variant="secondary"
                      size="icon"
                      className="extend-touch-target ms-auto size-8 shadow-none md:size-7"
                      asChild
                    >
                      <Link href={neighbours.previous.url}>
                        <ArrowLeft className="rtl:rotate-180" />
                        <span className="sr-only">
                          {dictionary?.common?.previous || "Previous"}
                        </span>
                      </Link>
                    </Button>
                  )}
                  {neighbours.next && (
                    <Button
                      variant="secondary"
                      size="icon"
                      className="extend-touch-target size-8 shadow-none md:size-7"
                      asChild
                    >
                      <Link href={neighbours.next.url}>
                        <span className="sr-only">
                          {dictionary?.common?.next || "Next"}
                        </span>
                        <ArrowRight className="rtl:rotate-180" />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
              {doc.description && (
                <p className="text-muted-foreground text-xl text-balance">
                  {doc.description}
                </p>
              )}
            </div>
            {links ? (
              <div className="flex items-center gap-2 pt-4">
                {links?.doc && (
                  <Badge asChild variant="secondary" className="rounded-full">
                    <a href={links.doc} target="_blank" rel="noreferrer">
                      Docs <ArrowUpRight className="ms-1 h-3 w-3" />
                    </a>
                  </Badge>
                )}
                {links?.api && (
                  <Badge asChild variant="secondary" className="rounded-full">
                    <a href={links.api} target="_blank" rel="noreferrer">
                      API Reference <ArrowUpRight className="ms-1 h-3 w-3" />
                    </a>
                  </Badge>
                )}
              </div>
            ) : null}
          </div>
          {fallback && (
            <p
              role="note"
              className="bg-muted text-muted-foreground rounded-lg px-4 py-3"
            >
              {dictionary.docs.notTranslated}
            </p>
          )}
          <div
            dir={fallback ? "ltr" : undefined}
            lang={fallback ? "en" : undefined}
            className="w-full flex-1 *:data-[slot=alert]:first:mt-0"
          >
            <MDX components={mdxComponents} />
            {params.slug?.[0] === "support" && params.slug.length <= 2 ? (
              <Suspense fallback={null}>
                <LatestAnswers lang={params.lang} guideSlug={params.slug[1]} />
              </Suspense>
            ) : null}
          </div>
        </div>
        <div className="mx-auto hidden h-16 w-full max-w-2xl items-center gap-2 sm:flex">
          {neighbours.previous && (
            <Button
              variant="secondary"
              size="sm"
              asChild
              className="shadow-none"
            >
              <Link href={neighbours.previous.url}>
                <ArrowLeft className="rtl:rotate-180" />{" "}
                {neighbours.previous.name}
              </Link>
            </Button>
          )}
          {neighbours.next && (
            <Button
              variant="secondary"
              size="sm"
              className="ms-auto shadow-none"
              asChild
            >
              <Link href={neighbours.next.url}>
                {neighbours.next.name} <ArrowRight className="rtl:rotate-180" />
              </Link>
            </Button>
          )}
        </div>
      </div>
      <div className="sticky top-[calc(var(--header-height)+2rem)] z-30 ms-auto mt-(--top-spacing) hidden h-[calc(100vh-var(--header-height)-4rem)] w-72 flex-col gap-4 overflow-hidden pb-8 xl:flex">
        <div className="h-(--top-spacing) shrink-0" />
        {doc.toc?.length ? (
          <div className="no-scrollbar overflow-y-auto px-8">
            <DocsTableOfContents toc={doc.toc} />
            <div className="h-12" />
          </div>
        ) : null}
      </div>
    </div>
  )
}
