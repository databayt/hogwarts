// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Whether a student's true/false selection means "true". The web player
 * stores "true"/"false"; older paths and the answer key use the option index
 * ("0" = True, the first option). Reading only "0" marked every web student
 * who chose "true" as having chosen "false".
 */
export function isTrueSelection(selection: string | null | undefined): boolean {
  const v = String(selection ?? "").trim().toLowerCase()
  return v === "0" || v === "true" || v === "صح" || v === "صحيح"
}
