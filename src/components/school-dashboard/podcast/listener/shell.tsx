// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

"use client"

import {
  createContext,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Home, Library, Search, Settings2, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"

import { usePodcastLabels } from "../use-labels"

interface SearchApi {
  query: string
  setQuery: (q: string) => void
}
const SearchContext = createContext<SearchApi>({
  query: "",
  setQuery: () => undefined,
})

/** The text typed in the radio's search field; views filter client-side. */
export const usePodcastSearch = () => useContext(SearchContext)

/**
 * The radio's frame: a floating pill tab bar (Home, Library) with a search
 * field, docked above the safe area. The mini-player rides above it.
 */
export function PodcastShell({
  canManage,
  children,
}: {
  canManage: boolean
  children: ReactNode
}) {
  const { labels, lang, dir } = usePodcastLabels()
  const pathname = usePathname()
  const [query, setQuery] = useState("")
  const [searching, setSearching] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const api = useMemo(() => ({ query, setQuery }), [query])

  const base = `/${lang}/podcast`
  const onLibrary = pathname?.startsWith(`${base}/library`) ?? false
  const onManage = pathname?.startsWith(`${base}/manage`) ?? false
  const onHome = !onLibrary && !onManage

  const tab = (
    href: string,
    active: boolean,
    label: string,
    icon: ReactNode
  ) => (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-w-24 flex-1 flex-col items-center gap-0.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors",
        active
          ? "bg-primary/10 text-primary"
          : "text-muted-foreground hover:text-foreground"
      )}
    >
      {icon}
      {label}
    </Link>
  )

  return (
    <SearchContext.Provider value={api}>
      <div dir={dir} className="mx-auto w-full max-w-5xl pb-44">
        {canManage && !onManage ? (
          <div className="flex justify-end pb-2">
            <Link
              href={`${base}/manage`}
              className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-xs"
            >
              <Settings2 className="size-3.5" />
              {labels.manage.title}
            </Link>
          </div>
        ) : null}
        {children}
      </div>

      {onManage ? null : (
        <nav
          dir={dir}
          aria-label={labels.title}
          className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 flex justify-center px-3"
        >
          <div className="pointer-events-auto flex w-full max-w-xl items-center gap-2">
            {searching ? (
              <div className="border-border/60 bg-background/70 flex h-14 flex-1 items-center gap-2 rounded-full border ps-4 pe-2 shadow-lg backdrop-blur-xl">
                <Search className="text-muted-foreground size-4 shrink-0" />
                <Input
                  ref={inputRef}
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={labels.searchPlaceholder}
                  aria-label={labels.searchPlaceholder}
                  className="h-10 border-0 bg-transparent shadow-none focus-visible:ring-0"
                />
                <button
                  type="button"
                  aria-label={labels.player.close}
                  onClick={() => {
                    setQuery("")
                    setSearching(false)
                  }}
                  className="text-muted-foreground hover:text-foreground grid size-10 place-items-center rounded-full"
                >
                  <X className="size-5" />
                </button>
              </div>
            ) : (
              <>
                <div className="border-border/60 bg-background/70 flex h-14 flex-1 items-center gap-1 rounded-full border p-1 shadow-lg backdrop-blur-xl">
                  {tab(
                    base,
                    onHome,
                    labels.tabs.home,
                    <Home className="size-5" />
                  )}
                  {tab(
                    `${base}/library`,
                    onLibrary,
                    labels.tabs.library,
                    <Library className="size-5" />
                  )}
                </div>
                <button
                  type="button"
                  aria-label={labels.tabs.search}
                  onClick={() => setSearching(true)}
                  className="border-border/60 bg-background/70 grid size-14 shrink-0 place-items-center rounded-full border shadow-lg backdrop-blur-xl"
                >
                  <Search className="size-5" />
                </button>
              </>
            )}
          </div>
        </nav>
      )}
    </SearchContext.Provider>
  )
}
