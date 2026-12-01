// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Pure utilities for diffing two translation dictionaries.
 *
 * Used by `scripts/dev-i18n-sync.ts` (CLI) and any future CI gate that
 * wants to fail the build when AR/EN drift. Pure functions — no I/O, no
 * console, no chalk — so they're trivially testable and safe to import
 * from server actions or edge runtimes.
 */

/** Any JSON-shaped object. Translations are leaves, sub-namespaces are nested. */
export type Dictionary = {
  readonly [key: string]:
    | Dictionary
    | string
    | number
    | boolean
    | null
    | unknown[]
}

/**
 * Walk a dictionary tree and return every leaf path as a dot-delimited string.
 *
 * Examples:
 *   {a:{b:"x"}} → ["a.b"]
 *   {a:["x"]}   → ["a"]   (arrays treated as leaves so we don't recurse into them)
 *   {a:null}    → ["a"]   (null is a leaf)
 *   {}          → []
 */
export function flattenKeys(obj: Dictionary, prefix = ""): string[] {
  const keys: string[] = []

  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key

    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      keys.push(...flattenKeys(value as Dictionary, fullKey))
    } else {
      keys.push(fullKey)
    }
  }

  return keys
}

export interface KeyDiff {
  /** Keys present in `b` that are missing from `a`. */
  missingFromA: string[]
  /** Keys present in `a` that are missing from `b`. */
  missingFromB: string[]
}

/**
 * Generic key set diff. Returned arrays are sorted alphabetically so the
 * output is stable across runs (matters for CI logs and diff-on-fail).
 */
export function diffKeys(a: string[], b: string[]): KeyDiff {
  const setA = new Set(a)
  const setB = new Set(b)
  return {
    missingFromA: b.filter((k) => !setA.has(k)).sort(),
    missingFromB: a.filter((k) => !setB.has(k)).sort(),
  }
}

export interface TranslationFileDiff {
  /** Keys present in EN that the AR file is missing. */
  missingInAr: string[]
  /** Keys present in AR that the EN file is missing. */
  missingInEn: string[]
  /** True when both dictionaries have identical leaf paths. */
  isSynced: boolean
}

/**
 * CLDR plural categories that only SOME languages have. Arabic uses six
 * (zero, one, two, few, many, other); English only `one` and `other`. A
 * `.zero` / `.two` / `.few` / `.many` leaf that exists in one language only is
 * therefore language grammar, not drift — adding a fake English `few` would be
 * the bug.
 */
const LANGUAGE_SPECIFIC_PLURALS = new Set(["zero", "two", "few", "many"])

/**
 * Is `key` a language-specific plural form whose group exists on the side
 * that lacks it? The group exists when a sibling `other` leaf is there
 * (`other` is the one category every language must carry). A lone `…few` with
 * no `…other` beside it is a real, half-written key and still counts as drift.
 */
function isLanguageSpecificPlural(
  key: string,
  otherSide: Set<string>
): boolean {
  const dot = key.lastIndexOf(".")
  if (dot < 0) return false
  const category = key.slice(dot + 1)
  if (!LANGUAGE_SPECIFIC_PLURALS.has(category)) return false
  return otherSide.has(`${key.slice(0, dot)}.other`)
}

/**
 * Convenience wrapper for the dictionary-pair case (the script's primary
 * caller). Returns `isSynced: true` only when both sides have exactly the
 * same leaf paths.
 */
export function compareTranslationFiles(
  arContent: Dictionary,
  enContent: Dictionary
): TranslationFileDiff {
  const arKeys = flattenKeys(arContent)
  const enKeys = flattenKeys(enContent)
  const diff = diffKeys(arKeys, enKeys)
  const arSet = new Set(arKeys)
  const enSet = new Set(enKeys)
  // `missingFromA` = in EN, absent from AR; `missingFromB` = in AR, absent from EN.
  const missingInAr = diff.missingFromA.filter(
    (k) => !isLanguageSpecificPlural(k, arSet)
  )
  const missingInEn = diff.missingFromB.filter(
    (k) => !isLanguageSpecificPlural(k, enSet)
  )
  return {
    missingInAr,
    missingInEn,
    isSynced: missingInAr.length === 0 && missingInEn.length === 0,
  }
}
