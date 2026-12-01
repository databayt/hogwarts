// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Skeleton } from "@/components/ui/skeleton"

/**
 * The school home before it streams: the hero (headline block on one side,
 * the large video frame beside it), then the first content band. The cream
 * page ground comes from the layout; this only reserves the shapes so the
 * hero doesn't jump when the video poster lands.
 */
export default function Loading() {
  return (
    <div className="space-y-12 px-4 py-12 md:px-10 md:py-20">
      <div className="grid items-center gap-8 lg:grid-cols-2">
        <div className="space-y-4">
          <Skeleton className="h-12 w-4/5 md:h-16" />
          <Skeleton className="h-12 w-3/5 md:h-16" />
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="mt-4 h-12 w-40 rounded-full" />
        </div>
        <Skeleton className="aspect-video w-full rounded-3xl" />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-40 w-full rounded-2xl" />
        ))}
      </div>
    </div>
  )
}
