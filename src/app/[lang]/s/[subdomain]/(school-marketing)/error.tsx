"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { useEffect } from "react"
import Link from "next/link"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Icons } from "@/components/icons"
import { useReportDigest } from "@/components/report-issue/use-digest"

interface ErrorProps {
  error: Error & { digest?: string }
  reset: () => void
}

export default function SiteError({ error, reset }: ErrorProps) {
  useReportDigest(error)

  useEffect(() => {
    // Log error to monitoring service in production
    if (process.env.NODE_ENV === "production") {
      // Sentry.captureException(error)
    } else {
      console.error("Site error:", error)
    }
  }, [error])

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-8 p-8">
      <Alert variant="destructive" className="max-w-md">
        <Icons.alertCircle className="h-4 w-4" />
        <AlertTitle>Page unavailable</AlertTitle>
        <AlertDescription className="mt-2 space-y-2">
          <p>We encountered an error loading this page. Please try again.</p>
          {error.digest && (
            <p className="text-muted-foreground text-xs">
              Error reference: {error.digest}
            </p>
          )}
        </AlertDescription>
      </Alert>

      <div className="flex gap-4">
        <Button onClick={reset} variant="outline" className="gap-2">
          <Icons.refresh className="h-4 w-4" />
          Try again
        </Button>
        <Button variant="ghost" className="gap-2" asChild>
          <Link href="/">
            <Icons.home className="h-4 w-4" />
            Go home
          </Link>
        </Button>
      </div>
    </div>
  )
}
