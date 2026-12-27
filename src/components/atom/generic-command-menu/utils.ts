// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { normalizeForMatch } from "./normalize"
import type { RecentItem, Role, SearchItem } from "./types"

const RECENT_ITEMS_KEY = "command-menu-recent"
const MAX_RECENT_ITEMS = 10

/**
 * Filter search items by user role
 */
export function filterByRole(items: SearchItem[], role?: Role): SearchItem[] {
  if (!role) return items

  return items.filter((item) => {
    if (!item.roles || item.roles.length === 0) return true
    return item.roles.includes(role)
  })
}

/**
 * Give static items their title in the reader's language.
 *
 * The hand-written configs are in English; `commandMenu.items` holds the
 * translation by item id and `commandMenu.crumbs` by English crumb. The
 * English words stay as keywords, so either language finds the page.
 */
export function localizeItems(
  items: SearchItem[],
  commandMenu?: Record<string, unknown>
): SearchItem[] {
  const titles = commandMenu?.items as Record<string, string> | undefined
  const crumbs = commandMenu?.crumbs as Record<string, string> | undefined
  if (!titles && !crumbs) return items

  return items.map((item) => ({
    ...item,
    title: titles?.[item.id] ?? item.title,
    breadcrumb: item.breadcrumb?.map((crumb) => crumbs?.[crumb] ?? crumb),
    keywords: [...(item.keywords ?? []), item.title],
  }))
}

/**
 * Get recent items from localStorage
 */
export function getRecentItems(): RecentItem[] {
  if (typeof window === "undefined") return []

  try {
    const stored = localStorage.getItem(RECENT_ITEMS_KEY)
    if (!stored) return []

    const items: RecentItem[] = JSON.parse(stored)

    // Filter out items older than 30 days
    const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000
    const validItems = items.filter((item) => item.timestamp > thirtyDaysAgo)

    // Sort by timestamp (most recent first)
    return validItems.sort((a, b) => b.timestamp - a.timestamp)
  } catch (error) {
    console.error("Failed to get recent items:", error)
    return []
  }
}

/**
 * Save a recent item to localStorage
 */
export function saveRecentItem(item: Omit<RecentItem, "timestamp">): void {
  if (typeof window === "undefined") return

  try {
    const recent = getRecentItems()

    // Remove existing entry if present
    const filtered = recent.filter((r) => r.id !== item.id)

    // Add new item at the beginning
    const newRecent: RecentItem[] = [
      { ...item, timestamp: Date.now() },
      ...filtered,
    ].slice(0, MAX_RECENT_ITEMS)

    localStorage.setItem(RECENT_ITEMS_KEY, JSON.stringify(newRecent))
  } catch (error) {
    console.error("Failed to save recent item:", error)
  }
}

/**
 * Clear all recent items
 */
export function clearRecentItems(): void {
  if (typeof window === "undefined") return

  try {
    localStorage.removeItem(RECENT_ITEMS_KEY)
  } catch (error) {
    console.error("Failed to clear recent items:", error)
  }
}

/**
 * Filter items by search query.
 *
 * Uses `normalizeForMatch` so the query "أحم" matches a title stored as
 * "احمد" (alef variants), "علي" matches "على" (ya), "Café" matches "cafe"
 * (Latin diacritics), etc. Both sides of the comparison are normalized so
 * the user can type in either language regardless of how the data is stored.
 */
export function filterByQuery(
  items: SearchItem[],
  query: string
): SearchItem[] {
  if (!query) return items

  const nq = normalizeForMatch(query)
  if (!nq) return items

  return items.filter((item) => {
    const haystack = [
      item.title,
      item.description ?? "",
      ...(item.keywords ?? []),
      ...(item.breadcrumb ?? []),
    ]
      .map(normalizeForMatch)
      .join(" ")
    return haystack.includes(nq)
  })
}

/**
 * Convert recent items to search items, preserving the optional `kind` so
 * dynamic-entity recents (e.g. a previously-clicked student row) keep
 * their entity icon when re-rendered.
 */
export function recentItemsToSearchItems(
  recentItems: RecentItem[]
): SearchItem[] {
  return recentItems.map((item) => ({
    id: item.id,
    title: item.title,
    type: "recent" as const,
    href: item.href,
    kind: item.kind,
  }))
}
