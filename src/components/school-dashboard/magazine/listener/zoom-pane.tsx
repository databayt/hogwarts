// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useCallback, useEffect, useRef, useState } from "react"

const MAX_SCALE = 5
const DOUBLE_TAP_SCALE = 2.5
const TAP_MS = 300
const TAP_SLOP_PX = 8
const DOUBLE_TAP_DIST_PX = 32

interface Transform {
  s: number
  x: number
  y: number
}
const IDENTITY: Transform = { s: 1, x: 0, y: 0 }

export interface ZoomControl {
  zoomBy: (factor: number) => void
  reset: () => void
}

/**
 * One page image with zoom and pan, by CSS transform and pointer events (no
 * dependency): pinch, double-tap, wheel to zoom; drag to pan while zoomed. The
 * pane reports whether it is zoomed so the carousel can stop swiping, and resets
 * itself when its slide is no longer the active one.
 */
export function ZoomPane({
  src,
  alt,
  active,
  onZoomChange,
  controlRef,
}: {
  src: string
  alt: string
  active: boolean
  onZoomChange: (zoomed: boolean) => void
  /** The active pane publishes its zoom buttons here. */
  controlRef: { current: ZoomControl | null }
}) {
  const box = useRef<HTMLDivElement>(null)
  const [t, setT] = useState<Transform>(IDENTITY)
  const tRef = useRef<Transform>(IDENTITY)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<{
    startDist: number
    startScale: number
  } | null>(null)
  const tap = useRef<{ time: number; x: number; y: number } | null>(null)
  const down = useRef<{ time: number; x: number; y: number } | null>(null)
  const dragged = useRef(false)

  const apply = useCallback(
    (next: Transform) => {
      const el = box.current
      const w = el?.clientWidth ?? 0
      const h = el?.clientHeight ?? 0
      const s = Math.min(MAX_SCALE, Math.max(1, next.s))
      const maxX = ((s - 1) * w) / 2
      const maxY = ((s - 1) * h) / 2
      const clamped: Transform =
        s <= 1.001
          ? IDENTITY
          : {
              s,
              x: Math.min(maxX, Math.max(-maxX, next.x)),
              y: Math.min(maxY, Math.max(-maxY, next.y)),
            }
      const wasZoomed = tRef.current.s > 1.001
      tRef.current = clamped
      setT(clamped)
      const zoomed = clamped.s > 1.001
      if (zoomed !== wasZoomed) onZoomChange(zoomed)
    },
    [onZoomChange]
  )

  /** Zoom to `newScale`, keeping the point (px, py), from the pane's centre, fixed. */
  const zoomAt = useCallback(
    (px: number, py: number, newScale: number) => {
      const cur = tRef.current
      const s = Math.min(MAX_SCALE, Math.max(1, newScale))
      const k = s / cur.s
      apply({ s, x: px - (px - cur.x) * k, y: py - (py - cur.y) * k })
    },
    [apply]
  )

  const reset = useCallback(() => apply(IDENTITY), [apply])

  // Publish the zoom buttons while active (the reader calls `reset` as the
  // slide changes, before this pane stops being the active one).
  useEffect(() => {
    if (!active) return
    const control: ZoomControl = {
      zoomBy: (factor) => zoomAt(0, 0, tRef.current.s * factor),
      reset,
    }
    controlRef.current = control
    return () => {
      if (controlRef.current === control) controlRef.current = null
    }
  }, [active, zoomAt, reset, controlRef])

  // Wheel needs a native, non-passive listener to stop the page scrolling.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const px = e.clientX - rect.left - rect.width / 2
      const py = e.clientY - rect.top - rect.height / 2
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))
      zoomAt(px, py, tRef.current.s * factor)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [zoomAt])

  const centre = (e: { clientX: number; clientY: number }) => {
    const rect = box.current!.getBoundingClientRect()
    return {
      x: e.clientX - rect.left - rect.width / 2,
      y: e.clientY - rect.top - rect.height / 2,
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 1) {
      down.current = { time: Date.now(), x: e.clientX, y: e.clientY }
      dragged.current = false
    }
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      gesture.current = {
        startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        startScale: tRef.current.s,
      }
      dragged.current = true
    }
    if (tRef.current.s > 1.001 || pointers.current.size === 2) {
      e.currentTarget.setPointerCapture(e.pointerId)
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const cur = { x: e.clientX, y: e.clientY }
    pointers.current.set(e.pointerId, cur)

    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
      const mid = centre({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 })
      zoomAt(
        mid.x,
        mid.y,
        gesture.current.startScale * (dist / gesture.current.startDist)
      )
      return
    }
    if (pointers.current.size === 1 && tRef.current.s > 1.001) {
      const dx = cur.x - prev.x
      const dy = cur.y - prev.y
      if (Math.abs(dx) + Math.abs(dy) > 0) dragged.current = true
      apply({
        s: tRef.current.s,
        x: tRef.current.x + dx,
        y: tRef.current.y + dy,
      })
    } else if (
      down.current &&
      Math.hypot(cur.x - down.current.x, cur.y - down.current.y) > TAP_SLOP_PX
    ) {
      dragged.current = true
    }
  }

  const onPointerUp = (e: React.PointerEvent) => {
    const wasOnly = pointers.current.size === 1
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) gesture.current = null
    if (!wasOnly || dragged.current || !down.current) return

    // A tap that did not move. Two close taps in a row toggle the zoom.
    const now = Date.now()
    if (now - down.current.time > TAP_MS) return
    const last = tap.current
    if (
      last &&
      now - last.time < TAP_MS &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE_TAP_DIST_PX
    ) {
      tap.current = null
      if (tRef.current.s > 1.001) reset()
      else {
        const p = centre(e)
        zoomAt(p.x, p.y, DOUBLE_TAP_SCALE)
      }
      return
    }
    tap.current = { time: now, x: e.clientX, y: e.clientY }
  }

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) gesture.current = null
  }

  const zoomed = t.s > 1.001
  return (
    <div
      ref={box}
      className="grid size-full place-items-center overflow-hidden select-none"
      style={{ touchAction: zoomed ? "none" : "pan-y" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        decoding="async"
        className="max-h-full max-w-full object-contain will-change-transform"
        style={{
          transform: `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.s})`,
          cursor: zoomed ? "grab" : "zoom-in",
        }}
      />
    </div>
  )
}
