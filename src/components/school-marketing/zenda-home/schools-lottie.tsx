// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// Ported from zenda (home/schools-lottie). Renders under the `.zenda-clone`
// CSS scope (see src/styles/zenda-clone.css).

"use client"

import { useEffect, useRef, useState } from "react"
import type { LottieRefCurrentProps } from "lottie-react"

type LottieComponent = typeof import("lottie-react").default

// The "Institutes" Lottie from zenda.com (Webflow embed: autoplay off, no loop).
// We mirror the Webflow behaviour — play it once when it first scrolls into
// view — but nothing is downloaded until the placeholder is NEAR the viewport:
// the lottie-react player (~80 KB) and the animation JSON (a static asset, kept
// out of the JS bundle) both used to load on every home visit, below the fold,
// on whatever line the visitor had.
export function InstitutesLottie() {
  const [data, setData] = useState<unknown>(null)
  const [Player, setPlayer] = useState<LottieComponent | null>(null)
  const lottieRef = useRef<LottieRefCurrentProps | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const playedRef = useRef(false)

  // Fetch player + JSON once the placeholder is within ~one screen.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    let active = true
    const load = () => {
      void Promise.all([
        import("lottie-react"),
        fetch("/lottie/institutes.json").then((r) => r.json()),
      ])
        .then(([mod, d]) => {
          if (!active) return
          setPlayer(() => mod.default)
          setData(d)
        })
        .catch(() => {})
    }
    if (typeof IntersectionObserver === "undefined") {
      load()
      return () => {
        active = false
      }
    }
    const near = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          near.disconnect()
          load()
        }
      },
      { rootMargin: "100% 0px" }
    )
    near.observe(el)
    return () => {
      active = false
      near.disconnect()
    }
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!data || !Player || !el) return
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && !playedRef.current) {
            playedRef.current = true
            lottieRef.current?.goToAndPlay(0, true)
          }
        }
      },
      { threshold: 0.25 }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [data, Player])

  return (
    <div
      ref={containerRef}
      school-lottie=""
      className="schools_lottie-placeholder"
    >
      {data && Player ? (
        <Player
          lottieRef={lottieRef}
          animationData={data}
          loop={false}
          autoplay={false}
          className="schools_lottie"
          style={{ width: "100%", aspectRatio: "2506 / 1496" }}
        />
      ) : null}
    </div>
  )
}
