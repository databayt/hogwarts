"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { useEffect } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"

import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Icons } from "@/components/icons"
import { useReportDigest } from "@/components/report-issue/use-digest"

interface Props {
  error: Error & { digest?: string }
  reset: () => void
}

export default function LumosDashboardError({ error, reset }: Props) {
  useReportDigest(error)

  const params = useParams()
  const lang = (params?.lang as string) || "en"
  const subdomain = params?.subdomain as string
  const isRTL = lang === "ar"

  useEffect(() => {
    // Log the error to an error reporting service
    console.error("Lumos Dashboard Error:", error)
  }, [error])

  return (
    <div className="flex min-h-[50vh] w-full items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardContent className="pt-6">
          <div className="flex w-full justify-center">
            <Icons.alertCircle className="text-destructive size-12" />
          </div>
          <div className="mt-4 w-full text-center">
            <h2 className="text-xl font-semibold">
              {isRTL ? "خطأ في لوحة التعلم" : "Learning Dashboard Error"}
            </h2>
            <p className="text-muted-foreground mt-2 text-sm text-balance">
              {isRTL
                ? "عذراً، حدث خطأ أثناء تحميل لوحة التعلم. يرجى المحاولة مرة أخرى."
                : "Sorry, an error occurred while loading your learning dashboard. Please try again."}
            </p>
            {error.digest && (
              <p className="text-muted-foreground mt-2 text-xs">
                Error ID: {error.digest}
              </p>
            )}

            <div className="mt-6 flex flex-col gap-2">
              <Button onClick={reset} className="w-full">
                <Icons.refresh className="size-4" />
                {isRTL ? "إعادة المحاولة" : "Try Again"}
              </Button>
              <Link
                href={`/${lang}/lumos/courses`}
                className={buttonVariants({
                  variant: "outline",
                  className: "w-full",
                })}
              >
                <Icons.arrowLeft className="size-4" />
                {isRTL ? "تصفح الدورات" : "Browse Courses"}
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
