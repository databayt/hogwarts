// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { BookOpen } from "lucide-react"

import type { LandingSession } from "./types"

/**
 * The thumbnail for a session whose subject has no artwork: the subject's own
 * colour as a soft tint with a book glyph, instead of a bare grey square.
 * Direction-neutral (centred, no physical sides), so it reads the same in RTL.
 */
export function ArtFallback({
  session,
  className = "size-1/3",
}: {
  session: Pick<LandingSession, "color">
  className?: string
}) {
  const color = session.color
  return (
    <div
      aria-hidden="true"
      className="bg-muted text-muted-foreground flex h-full w-full items-center justify-center"
      style={
        color
          ? {
              backgroundColor: `color-mix(in oklab, ${color} 22%, var(--muted))`,
              color,
            }
          : undefined
      }
    >
      <BookOpen
        className={`${className} min-h-5 min-w-5 opacity-70`}
        strokeWidth={1.5}
      />
    </div>
  )
}
