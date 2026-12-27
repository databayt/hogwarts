"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"
import { useRouter } from "next/navigation"
import { type DialogProps } from "@radix-ui/react-dialog"
import { AnimatePresence, motion } from "framer-motion"
import { ChevronRight, Clock, Laptop, Moon, Search, Sun } from "lucide-react"
import { useTheme } from "next-themes"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useLocale } from "@/components/internationalization/use-locale"

import { kindIconMap } from "./kind-icon-map"
import { getKindLabel, SpotlightResultRow } from "./result-renderer"
import {
  buildSpotlightCategories,
  GLASS,
  SpotlightBar,
  SpotlightCategories,
  SpotlightCategoryIcons,
  SpotlightDialog,
  SpotlightDropdown,
  SpotlightEmpty,
  SpotlightGroup,
  SpotlightInput,
  SpotlightItem,
  SpotlightList,
  type SpotlightCategoryId,
} from "./spotlight-dialog"
import type {
  SearchConfig,
  SearchContext,
  SearchItem,
  SpotlightResult,
} from "./types"
import { useRecentItems } from "./use-recent-items"
import { useSpotlightSearch } from "./use-spotlight-search"
import { filterByQuery, filterByRole, localizeItems } from "./utils"

interface GenericCommandMenuProps extends DialogProps {
  config: SearchConfig
  context?: SearchContext
  /** Size of the trigger's glyph, e.g. `size-6` on the phone menu's row. */
  iconClassName?: string
}

export function GenericCommandMenu({
  config,
  context,
  iconClassName,
  ...props
}: GenericCommandMenuProps) {
  const router = useRouter()
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState("")
  const [activeCategory, setActiveCategory] =
    React.useState<SpotlightCategoryId | null>(null)
  const [showIcons, setShowIcons] = React.useState(false)
  const [hoveredCategory, setHoveredCategory] =
    React.useState<SpotlightCategoryId | null>(null)
  const [dropdownVisible, setDropdownVisible] = React.useState(false)
  const [dropdownExiting, setDropdownExiting] = React.useState(false)
  const { setTheme } = useTheme()
  const { recentSearchItems, addRecentItem } = useRecentItems()
  const { dictionary } = useDictionary()
  const { isRTL } = useLocale()

  // Ref to read showDropdown in callbacks without stale closures
  const showDropdownRef = React.useRef(false)

  // Get translations — `commandMenu` carries placeholder, category labels,
  // group names, and theme labels. Every label has a sensible English
  // fallback so the menu still renders during dictionary hydration.
  const commandMenuDict = dictionary?.commandMenu as
    | Record<string, string>
    | undefined
  const basePlaceholder =
    commandMenuDict?.placeholder || "Search students, teachers, classes…"
  const emptyMessage =
    config.emptyMessage || commandMenuDict?.noResults || "No results found."

  // Dictionary-driven category buttons (Pages / Actions / Settings / Theme).
  // Memoized so the array identity is stable across renders that don't
  // touch the dictionary — important for the AnimatePresence siblings.
  const categories = React.useMemo(
    () => buildSpotlightCategories(commandMenuDict),
    [commandMenuDict]
  )

  // Dynamic entity search (students, teachers, etc.) — only fires when the
  // dialog is open, the query is ≥ 2 chars, and we have a tenant context.
  // The hook handles its own debounce + transition + cancellation.
  const dynamicLocale =
    context?.locale === "ar" || context?.locale === "en"
      ? context.locale
      : undefined
  const {
    groups: dynamicGroups,
    isPending: dynamicPending,
    debouncedQuery,
  } = useSpotlightSearch({
    query,
    schoolId: context?.schoolId,
    locale: dynamicLocale,
    enabled: open,
  })

  // Translated entity-kind labels (Student / طالب / …) for the kind chip.
  const kindLabels =
    (commandMenuDict?.kinds as Record<string, string> | undefined) ?? {}
  const searchingHint = commandMenuDict?.searchingHint ?? "Searching…"
  const tooShortHint = commandMenuDict?.tooShortHint ?? ""
  const noResultsHint = commandMenuDict?.noResultsHint ?? ""

  // Whether dropdown should be visible (intent)
  const showDropdown = query.length > 0 || activeCategory !== null
  showDropdownRef.current = showDropdown

  // Icons show when: mouse moved, no dropdown intent, dropdown not exiting
  const iconsCanShow = showIcons && !showDropdown && !dropdownExiting

  // Reset state when dialog closes
  React.useEffect(() => {
    if (!open) {
      setQuery("")
      setActiveCategory(null)
      setShowIcons(false)
      setHoveredCategory(null)
      setDropdownVisible(false)
      setDropdownExiting(false)
    }
  }, [open])

  // Any mouse movement while open triggers the icon split
  React.useEffect(() => {
    if (!open) return
    const handler = () => setShowIcons(true)
    document.addEventListener("mousemove", handler, { once: true })
    return () => document.removeEventListener("mousemove", handler)
  }, [open])

  // Keyboard shortcuts: Cmd+K to open, Cmd+1/2/3/4 for categories
  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      // Cmd+K or / to toggle
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || e.key === "/") {
        if (
          (e.target instanceof HTMLElement && e.target.isContentEditable) ||
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        ) {
          return
        }
        e.preventDefault()
        setOpen((o) => !o)
      }

      // Cmd+1/2/3/4 for category shortcuts (only when open)
      if (open && (e.metaKey || e.ctrlKey)) {
        const categoryMap: Record<string, SpotlightCategoryId> = {
          "1": "navigation",
          "2": "actions",
          "3": "settings",
          "4": "theme",
        }
        const cat = categoryMap[e.key]
        if (cat) {
          e.preventDefault()
          setActiveCategory((prev) => (prev === cat ? null : cat))
          setShowIcons(true)
        }
      }
    }

    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [open])

  // Sequence dropdown: show after icons recover, hide before icons split
  React.useEffect(() => {
    if (showDropdown) {
      if (!showIcons) {
        // No icons to wait for - show dropdown immediately
        setDropdownVisible(true)
      }
      // If icons visible, wait for onExitComplete callback
    } else if (dropdownVisible) {
      // Start dropdown collapse
      setDropdownVisible(false)
      setDropdownExiting(true)
    }
  }, [showDropdown, showIcons, dropdownVisible])

  // Called when icons finish their exit (recover complete)
  const handleIconsExitComplete = React.useCallback(() => {
    if (showDropdownRef.current) {
      setDropdownVisible(true)
    }
  }, [])

  // Called when dropdown finishes its exit (collapse complete)
  const handleDropdownExitComplete = React.useCallback(() => {
    setDropdownExiting(false)
  }, [])

  // Filter items by role and query
  const filteredNavigation = React.useMemo(() => {
    let items = localizeItems(config.navigation || [], commandMenuDict)
    items = filterByRole(items, context?.currentRole)
    items = filterByQuery(items, query)
    return items
  }, [config.navigation, context?.currentRole, query, commandMenuDict])

  const filteredActions = React.useMemo(() => {
    let items = localizeItems(config.actions || [], commandMenuDict)
    items = filterByRole(items, context?.currentRole)
    items = filterByQuery(items, query)
    return items
  }, [config.actions, context?.currentRole, query, commandMenuDict])

  const filteredSettings = React.useMemo(() => {
    let items = localizeItems(config.settings || [], commandMenuDict)
    items = filterByQuery(items, query)
    return items
  }, [config.settings, query, commandMenuDict])

  const filteredRecent = React.useMemo(() => {
    if (!config.showRecent) return []
    return filterByQuery(recentSearchItems, query).slice(
      0,
      config.maxRecent || 5
    )
  }, [config.showRecent, config.maxRecent, recentSearchItems, query])

  const filteredThemes = React.useMemo(() => {
    const themeLabel = commandMenuDict?.theme || "Theme"
    const items: SearchItem[] = [
      {
        id: "light",
        title: commandMenuDict?.light || "Light",
        type: "setting",
        icon: Sun,
        keywords: ["light", "theme", themeLabel],
      },
      {
        id: "dark",
        title: commandMenuDict?.dark || "Dark",
        type: "setting",
        icon: Moon,
        keywords: ["dark", "theme", themeLabel],
      },
      {
        id: "system",
        title: commandMenuDict?.system || "System",
        type: "setting",
        icon: Laptop,
        keywords: ["system", "theme", themeLabel],
      },
    ]
    return filterByQuery(items, query).map((item) => ({
      ...item,
      id: `theme-${item.id}`,
      action: () => setTheme(item.id),
    }))
  }, [query, commandMenuDict, setTheme])

  // Command execution handler
  const runCommand = React.useCallback((command: () => unknown) => {
    setOpen(false)
    setQuery("")
    setActiveCategory(null)
    command()
  }, [])

  // Handle item selection
  const handleItemSelect = React.useCallback(
    (item: SearchItem) => {
      if (item.href) {
        addRecentItem({
          id: item.id,
          title: item.title,
          href: item.href,
          kind: item.kind,
        })
        runCommand(() => router.push(item.href as string))
      } else if (item.action) {
        runCommand(item.action)
      }
    },
    [addRecentItem, runCommand, router]
  )

  // Handle dynamic-result selection. The result row already prepends locale
  // to `href`; persist to recents with the kind so the icon survives reload.
  const handleDynamicResultSelect = React.useCallback(
    (result: SpotlightResult) => {
      addRecentItem({
        id: `dyn-${result.kind}-${result.id}`,
        title: result.label,
        href: result.href,
        kind: result.kind,
      })
      runCommand(() => router.push(result.href))
    },
    [addRecentItem, runCommand, router]
  )

  // Handle category toggle
  const handleCategorySelect = React.useCallback((id: SpotlightCategoryId) => {
    setActiveCategory((prev) => (prev === id ? null : id))
  }, [])

  // Render search item
  const renderItem = (item: SearchItem) => {
    const Icon = item.icon
    return (
      <SpotlightItem
        key={item.id}
        value={item.id}
        onSelect={() => handleItemSelect(item)}
      >
        {Icon && (
          <div data-slot="icon-wrapper">
            <Icon className="size-5" />
          </div>
        )}
        <div className="flex flex-1 flex-col">
          <span>{item.title}</span>
          {item.breadcrumb && item.breadcrumb.length > 0 && (
            <span className="text-muted-foreground flex items-center gap-1 text-xs">
              {item.breadcrumb.map((crumb, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && (
                    <ChevronRight className="size-3 rtl:rotate-180" />
                  )}
                  {crumb}
                </React.Fragment>
              ))}
            </span>
          )}
        </div>
        {item.shortcut && (
          <kbd className="bg-muted pointer-events-none hidden h-5 items-center gap-1 rounded border px-1.5 font-mono text-[10px] font-medium opacity-100 select-none sm:flex">
            {item.shortcut}
          </kbd>
        )}
      </SpotlightItem>
    )
  }

  // Should show a specific category group?
  const shouldShowGroup = (group: SpotlightCategoryId) => {
    if (!activeCategory) return true
    return activeCategory === group
  }

  return (
    <>
      <Button
        variant="link"
        size="icon"
        className="size-7 cursor-pointer transition-opacity hover:opacity-70"
        onClick={() => setOpen(true)}
        {...props}
      >
        <Search className={cn("size-4", iconClassName)} />
        <span className="sr-only">{commandMenuDict?.search || "Search"}</span>
      </Button>

      <SpotlightDialog
        open={open}
        onOpenChange={setOpen}
        title={commandMenuDict?.search}
        description={basePlaceholder}
      >
        <div className="flex w-full flex-col items-center">
          <div className="flex w-full items-center justify-center gap-2">
            {/* Unified container: bar + dropdown */}
            <motion.div
              animate={{
                width: iconsCanShow ? "calc(100% - 14rem)" : "100%",
              }}
              transition={{
                type: "spring",
                duration: 0.45,
                bounce: 0.1,
              }}
              className={cn(GLASS, "overflow-hidden rounded-[28px]")}
            >
              <SpotlightBar>
                <SpotlightInput
                  placeholder={hoveredCategory ? " " : basePlaceholder}
                  value={query}
                  onValueChange={setQuery}
                />
                {(() => {
                  const hoveredCat = hoveredCategory
                    ? categories.find((c) => c.id === hoveredCategory)
                    : null
                  if (!hoveredCat || query) return null
                  return (
                    <span className="text-muted-foreground/70 pointer-events-none absolute start-14 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
                      {hoveredCat.label}
                      <kbd className="bg-muted rounded px-1 py-0.5 font-mono text-[10px]">
                        ⌘
                      </kbd>
                      <kbd className="bg-muted rounded px-1 py-0.5 font-mono text-[10px]">
                        {hoveredCat.shortcut.slice(-1)}
                      </kbd>
                    </span>
                  )
                })()}
              </SpotlightBar>

              <AnimatePresence onExitComplete={handleDropdownExitComplete}>
                {dropdownVisible && (
                  <SpotlightDropdown key="dropdown">
                    <SpotlightCategories
                      activeCategory={activeCategory}
                      onSelect={handleCategorySelect}
                      categories={categories}
                    />
                    <SpotlightList>
                      <SpotlightEmpty>{emptyMessage}</SpotlightEmpty>

                      {/* Recent items — entity recents keep their kind icon */}
                      {shouldShowGroup("navigation") &&
                        filteredRecent.length > 0 && (
                          <SpotlightGroup>
                            {filteredRecent.map((item) => {
                              const KindIcon = item.kind
                                ? kindIconMap[item.kind]
                                : Clock
                              return (
                                <SpotlightItem
                                  key={item.id}
                                  value={`recent-${item.id}`}
                                  onSelect={() => handleItemSelect(item)}
                                >
                                  <div data-slot="icon-wrapper">
                                    <KindIcon className="size-5" />
                                  </div>
                                  <span dir="auto">{item.title}</span>
                                </SpotlightItem>
                              )
                            })}
                          </SpotlightGroup>
                        )}

                      {/* Dynamic entity results (students, teachers, …) —
                          only when the user typed ≥2 chars. Pre-empt empty
                          state with a "Searching…" hint while in flight. */}
                      {shouldShowGroup("navigation") &&
                        debouncedQuery.trim().length >= 2 &&
                        dynamicPending &&
                        dynamicGroups.length === 0 && (
                          <div className="text-muted-foreground/60 px-5 py-3 text-xs">
                            {searchingHint}
                          </div>
                        )}
                      {shouldShowGroup("navigation") &&
                        dynamicGroups.map((group) => (
                          <SpotlightGroup key={`dyn-${group.kind}`}>
                            {group.results.map((r) => (
                              <SpotlightResultRow
                                key={`${group.kind}-${r.id}`}
                                result={r}
                                kindLabel={getKindLabel(kindLabels, group.kind)}
                                locale={context?.locale ?? "en"}
                                onSelect={handleDynamicResultSelect}
                              />
                            ))}
                          </SpotlightGroup>
                        ))}

                      {/* Static navigation links (sidebar pages) */}
                      {shouldShowGroup("navigation") &&
                        filteredNavigation.length > 0 && (
                          <SpotlightGroup>
                            {filteredNavigation.map(renderItem)}
                          </SpotlightGroup>
                        )}

                      {/* Action items */}
                      {shouldShowGroup("actions") &&
                        filteredActions.length > 0 && (
                          <SpotlightGroup>
                            {filteredActions.map(renderItem)}
                          </SpotlightGroup>
                        )}

                      {/* Settings items */}
                      {shouldShowGroup("settings") &&
                        filteredSettings.length > 0 && (
                          <SpotlightGroup>
                            {filteredSettings.map(renderItem)}
                          </SpotlightGroup>
                        )}

                      {/* Theme switcher */}
                      {shouldShowGroup("theme") &&
                        filteredThemes.length > 0 && (
                          <SpotlightGroup>
                            {filteredThemes.map(renderItem)}
                          </SpotlightGroup>
                        )}
                    </SpotlightList>
                  </SpotlightDropdown>
                )}
              </AnimatePresence>
            </motion.div>

            {/* Category icons – cell division from bar edge */}
            <AnimatePresence onExitComplete={handleIconsExitComplete}>
              {iconsCanShow && (
                <SpotlightCategoryIcons
                  key="category-icons"
                  activeCategory={activeCategory}
                  onSelect={handleCategorySelect}
                  onHover={setHoveredCategory}
                  categories={categories}
                  rtl={isRTL}
                />
              )}
            </AnimatePresence>
          </div>
        </div>
      </SpotlightDialog>
    </>
  )
}
