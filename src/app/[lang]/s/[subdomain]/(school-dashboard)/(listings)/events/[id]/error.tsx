"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { useEffect } from "react"
import Link from "next/link"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Icons } from "@/components/icons"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useReportDigest } from "@/components/report-issue/use-digest"

interface ErrorProps {
  error: Error & { digest?: string }
  reset: () => void
}

export default function EventDetailError({ error, reset }: ErrorProps) {
  useReportDigest(error)

  const { dictionary } = useDictionary()
  const d = (dictionary?.school as any)?.events?.errorBoundary

  useEffect(() => {
    console.error("Event detail page error:", error)
  }, [error])

  return (
    <div className="grid gap-8">
      <Alert variant="destructive">
        <Icons.alertCircle className="h-4 w-4" />
        <AlertTitle>
          {d?.detailTitle || "Unable to load event details"}
        </AlertTitle>
        <AlertDescription className="mt-2 space-y-2">
          <p>
            {d?.detailDescription ||
              "An unexpected error occurred while loading the event details."}
          </p>
          {error.digest && (
            <p className="text-muted-foreground text-xs">
              {d?.errorRef || "Error reference"}: {error.digest}
            </p>
          )}
        </AlertDescription>
      </Alert>

      <div className="flex gap-4">
        <Button onClick={reset} variant="outline" className="gap-2">
          <Icons.refresh className="h-4 w-4" />
          {d?.tryAgain || "Try again"}
        </Button>
        <Button variant="ghost" asChild className="gap-2">
          <Link href="../">
            <Icons.arrowLeft className="h-4 w-4 rtl:rotate-180" />
            {d?.backToEvents || "Back to events"}
          </Link>
        </Button>
      </div>
    </div>
  )
}
