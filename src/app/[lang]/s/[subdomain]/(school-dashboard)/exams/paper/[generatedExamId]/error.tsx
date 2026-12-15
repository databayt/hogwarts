"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { useEffect } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Icons } from "@/components/icons"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useReportDigest } from "@/components/report-issue/use-digest"

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useReportDigest(error)

  const { dictionary } = useDictionary()

  useEffect(() => {
    console.error("Exam paper page error:", error)
  }, [error])

  return (
    <div className="container mx-auto py-6">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Icons.alertTriangle className="text-destructive h-5 w-5" />
            <CardTitle>Error Loading Page</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground">
            An error occurred while loading the exam paper page. Please try
            again.
          </p>
          {error.digest && (
            <p className="text-muted-foreground font-mono text-sm">
              Error ID: {error.digest}
            </p>
          )}
          <Button onClick={reset}>
            {dictionary?.common?.tryAgain || "Try again"}
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
