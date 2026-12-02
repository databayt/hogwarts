// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useCallback, useState, useTransition } from "react"
import {
  Check,
  CheckCircle2,
  MoreHorizontal,
  Plus,
  PlusCircle,
  Share,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet"
import { useWebPush } from "@/components/school-dashboard/notifications/use-web-push"

import { followShow } from "../actions"
import type { ShowDTO } from "../types"
import { usePodcastLabels } from "../use-labels"
import { CoverTile } from "./cards"

const DISMISSED_KEY = "podcast.notify.dismissed"

function dismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === "1"
  } catch {
    return false
  }
}
function remember() {
  try {
    window.localStorage.setItem(DISMISSED_KEY, "1")
  } catch {
    // private mode: the sheet may show again, nothing is lost
  }
}

/**
 * Follow state for one show. The first follow opens the "Get notified" sheet
 * unless this browser already receives pushes, cannot, or said "Not now".
 */
export function useShowFollow(showId: string, initial: boolean) {
  const { labels, lang } = usePodcastLabels()
  const push = useWebPush()
  const [following, setFollowing] = useState(initial)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  const set = useCallback(
    (next: boolean) => {
      setFollowing(next) // optimistic
      startTransition(async () => {
        const res = await followShow(showId, next)
        if (!res.ok) {
          setFollowing(!next)
          toast.error(
            labels.manage.errors[res.error] ?? labels.manage.errors.UNKNOWN
          )
          return
        }
        if (next && push.state === "off" && !dismissed()) setSheetOpen(true)
      })
    },
    [showId, push.state, labels]
  )

  const toggle = useCallback(() => set(!following), [set, following])

  const share = useCallback(
    async (title: string) => {
      const url = `${window.location.origin}/${lang}/podcast/${showId}`
      try {
        if (navigator.share) {
          await navigator.share({ title, url })
          return
        }
      } catch (e) {
        if ((e as DOMException)?.name === "AbortError") return
      }
      try {
        await navigator.clipboard.writeText(url)
        toast.success(labels.show.linkCopied)
      } catch {
        toast.error(labels.manage.errors.UNKNOWN)
      }
    },
    [lang, showId, labels]
  )

  return { following, pending, toggle, share, sheetOpen, setSheetOpen, push }
}

export type ShowFollow = ReturnType<typeof useShowFollow>

/**
 * The [ + | ⋯ ] capsule: + becomes ✓ once followed. ⋯ opens a menu whose top
 * row is two tiles, Follow and Share, as on the reference. `tint` is the
 * header's cream glass, so the capsule and its menu read as one surface.
 */
export function FollowCapsule({
  show,
  follow,
  tint,
}: {
  show: ShowDTO
  follow: ShowFollow
  tint: string
}) {
  const { labels, isRTL, dir } = usePodcastLabels()
  const label = follow.following ? labels.show.unfollow : labels.show.follow
  const FollowIcon = follow.following ? CheckCircle2 : PlusCircle
  return (
    <div
      className="flex h-11 items-center rounded-full text-neutral-900 shadow-sm"
      style={{ background: tint }}
    >
      <button
        type="button"
        onClick={follow.toggle}
        disabled={follow.pending}
        aria-pressed={follow.following}
        aria-label={label}
        className="grid h-11 w-12 place-items-center rounded-full"
      >
        {follow.following ? (
          <Check className="size-5" />
        ) : (
          <Plus className="size-5" />
        )}
      </button>
      <DropdownMenu dir={dir}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={labels.show.more}
            className="grid h-11 w-12 place-items-center rounded-full"
          >
            <MoreHorizontal className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align={isRTL ? "start" : "end"}
          sideOffset={8}
          collisionPadding={12}
          className="grid min-w-60 grid-cols-2 gap-1 rounded-3xl border-0 p-2 text-neutral-900 shadow-xl"
          style={{ background: tint }}
        >
          <DropdownMenuItem
            onSelect={follow.toggle}
            className="flex-col gap-1.5 rounded-2xl py-3 text-sm font-medium focus:bg-black/5"
          >
            <FollowIcon className="size-6 text-neutral-900" />
            {label}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => void follow.share(show.title)}
            className="flex-col gap-1.5 rounded-2xl py-3 text-sm font-medium focus:bg-black/5"
          >
            <Share className="size-6 text-neutral-900" />
            {labels.show.share}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** "Get notified about new episodes": enable web push, or "Not now". */
export function NotifySheet({
  show,
  follow,
}: {
  show: ShowDTO
  follow: ShowFollow
}) {
  const { labels, dir } = usePodcastLabels()
  const { push } = follow
  const [busy, setBusy] = useState(false)

  const close = () => {
    remember()
    follow.setSheetOpen(false)
  }

  const enable = async () => {
    setBusy(true)
    try {
      const res = await push.enable()
      if (res === "on") toast.success(labels.notify.enabled)
      else if (res === "denied") toast.error(labels.notify.denied)
      else toast.error(labels.notify.failed)
    } finally {
      setBusy(false)
      close()
    }
  }

  return (
    <Sheet open={follow.sheetOpen} onOpenChange={(o) => (o ? null : close())}>
      <SheetContent
        side="bottom"
        dir={dir}
        className="mx-auto flex h-[92svh] max-w-md flex-col gap-0 overflow-hidden rounded-t-[2rem] p-0"
      >
        {/* A phone's lock screen with the show's notification on it. */}
        <div
          aria-hidden
          className="from-background to-muted relative flex h-[46%] shrink-0 justify-center overflow-hidden bg-gradient-to-b pt-8"
        >
          <div className="bg-muted-foreground/15 relative flex h-full w-3/5 flex-col justify-end rounded-b-[2.5rem] px-4 pb-10">
            <div className="bg-background flex items-center gap-3 rounded-2xl p-3 shadow-lg">
              <CoverTile
                src={show.coverUrl}
                accent={show.accentColor}
                className="size-10 shrink-0 rounded-lg"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="truncate text-xs font-semibold">{show.title}</p>
                <div className="bg-muted h-1.5 w-full rounded-full" />
                <div className="bg-muted h-1.5 w-4/5 rounded-full" />
              </div>
            </div>
            <div className="mt-6 flex justify-between px-2">
              <span className="bg-background/60 size-8 rounded-full" />
              <span className="bg-background/60 size-8 rounded-full" />
            </div>
            <span className="bg-foreground/30 absolute inset-x-1/3 bottom-3 h-1 rounded-full" />
          </div>
        </div>

        <div className="flex flex-1 flex-col px-8 pt-8 pb-[calc(2rem+env(safe-area-inset-bottom))] text-center">
          <div className="space-y-3">
            <SheetTitle className="text-2xl leading-tight font-bold">
              {labels.notify.title}
            </SheetTitle>
            <SheetDescription className="text-base leading-relaxed">
              {labels.notify.body}
            </SheetDescription>
          </div>
          <div className="mt-auto space-y-3">
            <Button
              type="button"
              size="lg"
              className="h-12 w-full rounded-full text-base"
              disabled={busy}
              onClick={enable}
            >
              {labels.notify.enable}
            </Button>
            <button
              type="button"
              onClick={close}
              className="text-primary h-10 w-full text-base font-semibold"
            >
              {labels.notify.notNow}
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
