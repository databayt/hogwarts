// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { Newspaper } from "lucide-react"

import { cn } from "@/lib/utils"

/** A cover image on its accent colour; the colour shows while it loads or when there is none. */
export function Cover({
  src,
  accent,
  className,
}: {
  src: string | null
  accent: string
  className?: string
}) {
  return (
    <div
      className={cn(
        "relative aspect-[3/4] w-full overflow-hidden rounded-2xl shadow-sm",
        className
      )}
      style={{ backgroundColor: accent }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          className="size-full object-cover"
          loading="lazy"
          decoding="async"
        />
      ) : (
        <div className="grid size-full place-items-center text-white/70">
          <Newspaper className="size-10" aria-hidden />
        </div>
      )}
    </div>
  )
}
