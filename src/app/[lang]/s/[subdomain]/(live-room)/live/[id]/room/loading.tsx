// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Skeleton } from "@/components/ui/skeleton"

/**
 * The room page before its pre-join card: slim school header, the hero card
 * (full-bleed artwork with the title block and the join action pinned to its
 * bottom), then the shelves. Drawn at once so the tap that opens a class
 * never lands on a blank screen. No text — only the outline.
 */
export default function Loading() {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <Skeleton className="size-8 rounded-full" />
        <Skeleton className="h-8 w-24 rounded-md" />
      </div>
      <div className="px-4 pb-6 md:px-8">
        <Skeleton className="relative h-[60dvh] w-full rounded-2xl md:h-[70dvh]" />
        <div className="mt-6 space-y-3">
          <Skeleton className="h-6 w-40" />
          <div className="grid gap-4 md:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-28 w-full rounded-xl" />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
