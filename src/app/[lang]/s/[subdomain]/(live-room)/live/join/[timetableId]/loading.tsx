// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Skeleton } from "@/components/ui/skeleton"

/**
 * The join link resolves a slot server-side, then either redirects into the
 * room or shows one centred state card (the page is a single column,
 * centred both ways). Same outline: an icon, two lines, an action row.
 */
export default function Loading() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6">
      <Skeleton className="size-14 rounded-full" />
      <Skeleton className="h-7 w-56 max-w-full" />
      <Skeleton className="h-4 w-72 max-w-full" />
      <Skeleton className="mt-2 h-24 w-full max-w-md rounded-xl" />
      <div className="mt-2 flex items-center gap-2">
        <Skeleton className="h-9 w-28 rounded-md" />
        <Skeleton className="h-9 w-24 rounded-md" />
      </div>
    </main>
  )
}
