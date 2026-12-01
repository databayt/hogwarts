"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"
import { Search, X } from "lucide-react"
import { parseAsString, useQueryState } from "nuqs"

import { Input } from "@/components/ui/input"

import { ASSIGNMENT_TYPES } from "./labels"

/**
 * The student's title search + type filter. Same `title` / `type` URL params
 * the staff table's toolbar writes (list-params.ts), so the server filters
 * (`getMyAssignments`) and a link is shareable. Typing is debounced; the
 * select applies at once.
 */
export function MyAssignmentsFilter({
  titleLabel,
  typeLabel,
  typeNames,
  resetLabel,
}: {
  /** Placeholder + accessible name of the search box (the "Title" column label). */
  titleLabel: string
  /** First select option — clears the filter (the "Type" column label). */
  typeLabel: string
  /** type enum → localised name. */
  typeNames: Record<string, string>
  /** Accessible name of the reset button (optional dictionary key). */
  resetLabel?: string
}) {
  const [title, setTitle] = useQueryState(
    "title",
    parseAsString.withDefault("").withOptions({ shallow: false })
  )
  const [type, setType] = useQueryState(
    "type",
    parseAsString.withDefault("").withOptions({ shallow: false })
  )
  const [draft, setDraft] = React.useState(title)

  React.useEffect(() => setDraft(title), [title])
  React.useEffect(() => {
    if (draft === title) return
    const id = setTimeout(() => setTitle(draft || null), 300)
    return () => clearTimeout(id)
  }, [draft, title, setTitle])

  const active = Boolean(title || type)

  return (
    <div role="search" className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-64">
        <Search
          className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={titleLabel}
          aria-label={titleLabel}
          className="ps-9"
        />
      </div>
      <select
        value={type}
        onChange={(e) => setType(e.target.value || null)}
        aria-label={typeLabel}
        className="border-input bg-background h-9 rounded-md border px-3 text-sm"
      >
        <option value="">{typeLabel}</option>
        {ASSIGNMENT_TYPES.map((v) => (
          <option key={v} value={v}>
            {typeNames[v] ?? v}
          </option>
        ))}
      </select>
      {active ? (
        <button
          type="button"
          onClick={() => {
            setDraft("")
            setTitle(null)
            setType(null)
          }}
          aria-label={resetLabel}
          className="text-muted-foreground hover:text-foreground inline-flex size-9 items-center justify-center rounded-md"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
