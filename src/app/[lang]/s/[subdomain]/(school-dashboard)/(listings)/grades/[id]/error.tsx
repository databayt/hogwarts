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

export default function GradeDetailError({ error, reset }: ErrorProps) {
  useReportDigest(error)

  const { dictionary } = useDictionary()
  const t = dictionary?.school?.grades

  useEffect(() => {
    console.error("Grade detail page error:", error)
  }, [error])

  return (
    <div className="grid gap-8">
      <Alert variant="destructive">
        <Icons.alertCircle className="h-4 w-4" />
        <AlertTitle>{t?.errorDetailTitle}</AlertTitle>
        <AlertDescription className="mt-2 space-y-2">
          <p>{t?.errorDescription}</p>
          {error.digest && (
            <p className="text-muted-foreground text-xs">
              {t?.errorReference}: <bdi dir="ltr">{error.digest}</bdi>
            </p>
          )}
        </AlertDescription>
      </Alert>

      <div className="flex gap-4">
        <Button onClick={reset} variant="outline" className="gap-2">
          <Icons.refresh className="h-4 w-4" />
          {t?.tryAgain}
        </Button>
        <Button variant="ghost" asChild className="gap-2">
          {/* Relative to /<lang>/grades/<id> — lands on the gradebook. */}
          <Link href="./book">
            <Icons.arrowLeft className="h-4 w-4 rtl:rotate-180" />
            {t?.backToGrades}
          </Link>
        </Button>
      </div>
    </div>
  )
}
