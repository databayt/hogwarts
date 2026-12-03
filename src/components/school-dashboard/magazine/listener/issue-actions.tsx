// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { Download, Printer, Share2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"

import { useMagazineLabels } from "../use-labels"

/**
 * Share (the native sheet, else the clipboard), print (the print block of the
 * issue page) and the original PDF. Same share path as the podcast.
 */
export function IssueActions({
  issueId,
  title,
  pdfUrl,
}: {
  issueId: string
  title: string
  pdfUrl: string | null
}) {
  const { labels, lang } = useMagazineLabels()

  const share = async () => {
    const url = `${window.location.origin}/${lang}/magazine/${issueId}`
    try {
      if (navigator.share) {
        await navigator.share({ title, url })
        return
      }
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return
    }
    try {
      await navigator.clipboard.writeText(url)
      toast.success(labels.issue.linkCopied)
    } catch {
      toast.error(labels.manage.errors.UNKNOWN)
    }
  }

  return (
    <div className="flex flex-wrap gap-3 print:hidden">
      <Button variant="outline" className="rounded-full" onClick={share}>
        <Share2 className="size-4" />
        {labels.issue.share}
      </Button>
      <Button
        variant="outline"
        className="rounded-full"
        onClick={() => window.print()}
      >
        <Printer className="size-4" />
        {labels.issue.print}
      </Button>
      {pdfUrl ? (
        <Button asChild variant="outline" className="rounded-full">
          <a href={pdfUrl} download>
            <Download className="size-4" />
            {labels.issue.downloadPdf}
          </a>
        </Button>
      ) : null}
    </div>
  )
}
