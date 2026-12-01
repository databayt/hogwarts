"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { useState, type ComponentProps } from "react"
import Link from "next/link"

/**
 * A `next/link` that prefetches on intent, not on sight.
 *
 * The dashboard's tiles and quick actions sit in the viewport of every role's
 * home page, and the default viewport prefetch fetched all of them on every
 * open — most of the traffic hitting the force-dynamic server was prefetch.
 * A hover, a touch or a focus is the signal that the visit is likely, so the
 * link starts at `prefetch={false}` and flips to the default once the person
 * shows intent (the same pattern as `messaging/mail-icon.tsx`).
 */
export function IntentLink({
  onMouseEnter,
  onTouchStart,
  onFocus,
  ...props
}: ComponentProps<typeof Link>) {
  const [intent, setIntent] = useState(false)
  return (
    <Link
      {...props}
      prefetch={intent ? null : false}
      onMouseEnter={(e) => {
        setIntent(true)
        onMouseEnter?.(e)
      }}
      onTouchStart={(e) => {
        setIntent(true)
        onTouchStart?.(e)
      }}
      onFocus={(e) => {
        setIntent(true)
        onFocus?.(e)
      }}
    />
  )
}
