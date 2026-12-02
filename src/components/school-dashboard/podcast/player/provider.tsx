// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"

import { useMediaSession } from "@/components/lumos/shared/video-player/hooks/use-media-session"

import { refreshEpisodeSource, saveEpisodeProgress } from "../actions"
import type { EpisodeDTO } from "../types"
import { usePodcastLabels } from "../use-labels"

// The chrome (mini-player + sheet) is code-split: a member who never plays
// anything never downloads it, and the provider itself is a few hundred bytes.
const PlayerChrome = lazy(() => import("./chrome"))

export const SPEEDS = [1, 1.25, 1.5, 2] as const
const SAVE_EVERY_MS = 10_000
const COMPLETE_AT = 0.95

export interface PlayerState {
  episode: EpisodeDTO | null
  playing: boolean
  loading: boolean
  error: boolean
  currentTime: number
  duration: number
  rate: number
  sheetOpen: boolean
}

export interface PlayerApi extends PlayerState {
  play: (episode: EpisodeDTO) => void
  toggle: () => void
  pause: () => void
  seek: (sec: number) => void
  skip: (deltaSec: number) => void
  setRate: (rate: number) => void
  close: () => void
  setSheetOpen: (open: boolean) => void
  /** The full-screen sheet registers the box a VIDEO episode should fill. */
  setVideoSlot: (el: HTMLElement | null) => void
}

const PlayerContext = createContext<PlayerApi | null>(null)

export function usePodcastPlayer(): PlayerApi {
  const ctx = useContext(PlayerContext)
  if (!ctx) throw new Error("usePodcastPlayer outside PodcastPlayerProvider")
  return ctx
}

/** Null outside the provider (pages render in tests and before hydration). */
export function useOptionalPodcastPlayer(): PlayerApi | null {
  return useContext(PlayerContext)
}

const OFFSCREEN: CSSProperties = {
  position: "fixed",
  insetBlockEnd: 0,
  insetInlineStart: 0,
  width: 1,
  height: 1,
  opacity: 0,
  pointerEvents: "none",
}

/**
 * ONE media element for the whole dashboard, mounted in the layout so playback
 * survives client navigation. Lazy: until something plays it renders only an
 * empty element (no chrome, no network).
 *
 * The source is set per EPISODE ID, never per URL: the signed URL differs on
 * every read, so keying on it would restart playback on each re-render.
 */
export function PodcastPlayerProvider({ children }: { children: ReactNode }) {
  const { lang } = usePodcastLabels()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [episode, setEpisode] = useState<EpisodeDTO | null>(null)
  const episodeRef = useRef<EpisodeDTO | null>(null)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [rate, setRateState] = useState(1)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const [videoStyle, setVideoStyle] = useState<CSSProperties>(OFFSCREEN)
  const lastSavedAt = useRef(0)
  const retried = useRef<string | null>(null)
  const pendingStart = useRef<number | null>(null)

  // ---- progress -----------------------------------------------------------
  const save = useCallback((completed = false) => {
    const el = videoRef.current
    const ep = episodeRef.current
    if (!el || !ep) return
    const pos = Math.floor(el.currentTime)
    if (pos <= 0 && !completed) return
    lastSavedAt.current = Date.now()
    void saveEpisodeProgress(ep.id, pos, completed)
  }, [])

  const beacon = useCallback(() => {
    const el = videoRef.current
    const ep = episodeRef.current
    if (!el || !ep || el.currentTime <= 0) return
    const done = el.duration > 0 && el.currentTime / el.duration >= COMPLETE_AT
    const body = JSON.stringify({
      episodeId: ep.id,
      positionSec: Math.floor(el.currentTime),
      completed: done,
    })
    if (
      !navigator.sendBeacon?.(
        "/api/podcast/progress",
        new Blob([body], { type: "application/json" })
      )
    ) {
      void fetch("/api/podcast/progress", {
        method: "POST",
        body,
        keepalive: true,
        headers: { "Content-Type": "application/json" },
      })
    }
  }, [])

  useEffect(() => {
    const onHide = () => beacon()
    window.addEventListener("pagehide", onHide)
    return () => window.removeEventListener("pagehide", onHide)
  }, [beacon])

  // Every 10 s while playing.
  useEffect(() => {
    if (!playing) return
    const id = window.setInterval(() => save(), SAVE_EVERY_MS)
    return () => window.clearInterval(id)
  }, [playing, save])

  // ---- source: one effect per episode id ---------------------------------
  const episodeId = episode?.id ?? null
  useEffect(() => {
    const el = videoRef.current
    const ep = episodeRef.current
    if (!el || !ep) return
    setError(false)
    setLoading(true)
    setCurrentTime(0)
    setDuration(ep.durationSec)
    retried.current = null
    el.src = ep.mediaUrl
    el.playbackRate = el.defaultPlaybackRate = rate
    el.load()
    // `rate` intentionally not a dependency: a speed change is not a new source.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeId])

  const onLoadedMetadata = useCallback(() => {
    const el = videoRef.current
    const ep = episodeRef.current
    if (!el || !ep) return
    setDuration(Number.isFinite(el.duration) ? el.duration : ep.durationSec)
    const saved = ep.progress
    const start =
      pendingStart.current ??
      (saved && !saved.completed && saved.positionSec > 3
        ? saved.positionSec
        : 0)
    pendingStart.current = null
    if (start > 0 && start < (el.duration || Infinity) - 3)
      el.currentTime = start
    void el.play().catch(() => setPlaying(false))
  }, [])

  // A signed URL can expire while the tab sleeps; ask for a fresh one once and
  // pick up where the listener was.
  const onError = useCallback(async () => {
    const el = videoRef.current
    const ep = episodeRef.current
    if (!el || !ep) return
    if (retried.current === ep.id) {
      setLoading(false)
      setError(true)
      return
    }
    retried.current = ep.id
    const at = el.currentTime
    const fresh = await refreshEpisodeSource(ep.id, lang as "ar" | "en")
    if (!fresh.ok || episodeRef.current?.id !== ep.id) {
      setLoading(false)
      setError(true)
      return
    }
    pendingStart.current = at
    el.src = fresh.data.episode.mediaUrl
    el.load()
  }, [lang])

  // ---- controls -----------------------------------------------------------
  const play = useCallback(
    (next: EpisodeDTO) => {
      const el = videoRef.current
      if (episodeRef.current?.id === next.id && el) {
        void el.play().catch(() => undefined)
        return
      }
      if (episodeRef.current) save()
      episodeRef.current = next
      setEpisode(next)
    },
    [save]
  )
  const pause = useCallback(() => videoRef.current?.pause(), [])
  const toggle = useCallback(() => {
    const el = videoRef.current
    if (!el) return
    if (el.paused) void el.play().catch(() => undefined)
    else el.pause()
  }, [])
  const seek = useCallback((sec: number) => {
    const el = videoRef.current
    if (!el) return
    el.currentTime = Math.max(0, Math.min(sec, el.duration || sec))
    setCurrentTime(el.currentTime)
  }, [])
  const skip = useCallback(
    (delta: number) => seek((videoRef.current?.currentTime ?? 0) + delta),
    [seek]
  )
  const setRate = useCallback((r: number) => {
    setRateState(r)
    if (videoRef.current) videoRef.current.playbackRate = r
  }, [])
  const close = useCallback(() => {
    save()
    videoRef.current?.pause()
    videoRef.current?.removeAttribute("src")
    videoRef.current?.load()
    episodeRef.current = null
    setEpisode(null)
    setSheetOpen(false)
    setPlaying(false)
  }, [save])

  // ---- media element events ----------------------------------------------
  const onTimeUpdate = useCallback(() => {
    const el = videoRef.current
    if (!el) return
    setCurrentTime(el.currentTime)
  }, [])

  // ---- a VIDEO episode fills the sheet's slot ----------------------------
  const isVideo = episode?.mediaType === "VIDEO"
  useEffect(() => {
    if (!isVideo || !sheetOpen || !slot) {
      setVideoStyle(OFFSCREEN)
      return
    }
    let raf = 0
    const follow = () => {
      const r = slot.getBoundingClientRect()
      setVideoStyle({
        position: "fixed",
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
        zIndex: 70,
        borderRadius: 16,
        objectFit: "contain",
        background: "black",
      })
      raf = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(raf)
  }, [isVideo, sheetOpen, slot])

  useMediaSession({
    videoRef,
    isPlaying: playing,
    currentTime,
    duration,
    playbackRate: rate,
  })
  useEffect(() => {
    if (!episode || !("mediaSession" in navigator)) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: episode.title,
      artist: episode.showTitle,
      artwork: episode.coverUrl ? [{ src: episode.coverUrl }] : [],
    })
  }, [episode])

  const api = useMemo<PlayerApi>(
    () => ({
      episode,
      playing,
      loading,
      error,
      currentTime,
      duration,
      rate,
      sheetOpen,
      play,
      toggle,
      pause,
      seek,
      skip,
      setRate,
      close,
      setSheetOpen,
      setVideoSlot: setSlot,
    }),
    [
      episode,
      playing,
      loading,
      error,
      currentTime,
      duration,
      rate,
      sheetOpen,
      play,
      toggle,
      pause,
      seek,
      skip,
      setRate,
      close,
    ]
  )

  return (
    <PlayerContext.Provider value={api}>
      {children}
      <video
        ref={videoRef}
        playsInline
        preload="metadata"
        style={videoStyle}
        onLoadedMetadata={onLoadedMetadata}
        onCanPlay={() => setLoading(false)}
        onWaiting={() => setLoading(true)}
        onPlaying={() => {
          setPlaying(true)
          setLoading(false)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false)
          save()
        }}
        onEnded={() => {
          setPlaying(false)
          save(true)
        }}
        onTimeUpdate={onTimeUpdate}
        onError={onError}
        onClick={isVideo ? toggle : undefined}
      />
      {episode ? (
        <Suspense fallback={null}>
          <PlayerChrome />
        </Suspense>
      ) : null}
    </PlayerContext.Provider>
  )
}
