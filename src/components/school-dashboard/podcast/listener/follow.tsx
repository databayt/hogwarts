// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import { useCallback, useState, useTransition } from "react"
import { Bell, Check, MoreHorizontal, Plus, Share } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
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

/** The [ + | ⋯ ] capsule: + becomes ✓ once followed; ⋯ opens Follow and Share. */
export function FollowCapsule({
  show,
  follow,
}: {
  show: ShowDTO
  follow: ShowFollow
}) {
  const { labels, isRTL } = usePodcastLabels()
  const label = follow.following ? labels.show.unfollow : labels.show.follow
  return (
    <div className="flex h-11 items-center rounded-full bg-white/20 text-white backdrop-blur-md">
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
      <DropdownMenu>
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
          className="bg-background/80 min-w-48 rounded-2xl backdrop-blur-xl"
        >
          <DropdownMenuItem onSelect={follow.toggle} className="gap-3 py-2.5">
            {follow.following ? (
              <Check className="size-4" />
            ) : (
              <Plus className="size-4" />
            )}
            {label}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => void follow.share(show.title)}
            className="gap-3 py-2.5"
          >
            <Share className="size-4" />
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
        className="mx-auto max-w-md rounded-t-3xl px-6 pt-8 pb-8"
      >
        <div className="space-y-6 text-center">
          <div
            aria-hidden
            className="bg-muted/60 mx-auto flex w-full max-w-xs items-center gap-3 rounded-2xl border p-3 text-start shadow-sm"
          >
            <CoverTile
              src={show.coverUrl}
              accent={show.accentColor}
              className="size-11 shrink-0 rounded-lg"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{show.title}</p>
              <p className="text-muted-foreground truncate text-xs">
                {labels.home.latest}
              </p>
            </div>
            <Bell className="text-primary size-5 shrink-0" />
          </div>
          <div className="space-y-2">
            <SheetTitle className="text-xl font-bold">
              {labels.notify.title}
            </SheetTitle>
            <SheetDescription>{labels.notify.body}</SheetDescription>
          </div>
          <div className="space-y-2">
            <Button
              type="button"
              size="lg"
              className="w-full rounded-full"
              disabled={busy}
              onClick={enable}
            >
              {labels.notify.enable}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="w-full rounded-full"
              onClick={close}
            >
              {labels.notify.notNow}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
