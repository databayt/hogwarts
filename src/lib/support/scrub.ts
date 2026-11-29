// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The gate every support entry passes before it goes live. An entry is shown
 * to other schools' bots and the public help center, so it must carry no
 * personal data: phone numbers, emails, login codes, PINs, or the name of
 * anyone on the school's roster. `scrub` only judges; it never rewrites — a
 * hit means a person fixes the text and tries again.
 *
 * Conservative on purpose: a rejected entry costs a minute, a leaked one
 * costs a school's trust. Ordinary numbers (versions, times, years, dates)
 * pass.
 */

export type ScrubKind = "phone" | "email" | "code" | "pin" | "name"

export interface ScrubHit {
  kind: ScrubKind
  /** Masked for numbers (never echo a secret into a log), the name for names. */
  sample: string
}

export interface ScrubResult {
  ok: boolean
  hits: ScrubHit[]
}

const TASHKEEL = /[\u064B-\u0652\u0670\u0640]/g
const ARABIC_INDIC = /[\u0660-\u0669]/g
const EXT_ARABIC_INDIC = /[\u06F0-\u06F9]/g

/** ٠-٩ and ۰-۹ → 0-9. */
export function asciiDigits(text: string): string {
  return text
    .replace(ARABIC_INDIC, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(EXT_ARABIC_INDIC, (c) => String(c.charCodeAt(0) - 0x06f0))
}

/**
 * Lower-case; strip tashkeel and tatweel; fold أإآٱ→ا, ة→ه, ى→ي — the same
 * folds the matcher uses, so «فاطمة» and «فاطمه» are one name here.
 */
export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(TASHKEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
}

const tokens = (text: string): string[] =>
  normalizeArabic(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/**
 * Roster tokens keep «ى» apart from «ي»: folding them would make the
 * preposition «على» the name «علي» and block nearly every Arabic sentence.
 */
const nameTokens = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(TASHKEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Everyday words that are also given names: a lone one never blocks. */
const COMMON_WORDS = new Set(["ولي", "امر", "امل", "نور", "وعد"])

const mask = (s: string) => (s.length <= 2 ? "*" : `${s[0]}…${s[s.length - 1]}`)

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu
/** A run of digits with the separators people put in phone numbers. */
const PHONE_RUN = /\+?\d(?:[\d\s\-().]*\d)?/g
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const CODE = /(?<![\d])\d{5,6}(?![\d])/g
const PIN =
  /(?:\bpin\b|\bpasscode\b|\bpassword\b|رمز|كلم[ةه]\s+المرور|الرقم\s+السري)[^\d\n]{0,25}(\d{4})(?!\d)/giu

/** Arabic one-letter prefixes (و ب ل ف ك) a name can wear: «لمحمد». */
const AR_PREFIX = /^[وبلفك]/

/**
 * @param roster full names and given names of the school's people. A
 *   multi-word entry matches as a phrase; a single word counts when it is at
 *   least 3 characters (so a stray «Al» never blocks everything).
 */
export function scrub(
  text: string,
  options: { roster?: string[]; allow?: string[] } = {}
): ScrubResult {
  const hits: ScrubHit[] = []
  const t = asciiDigits(text)

  for (const m of t.matchAll(EMAIL))
    hits.push({ kind: "email", sample: mask(m[0]) })

  // Phones: "+" then 8+ digits, or 9+ digits, with spaces/dashes allowed. An
  // ISO date (2026-11-29) has 8 digits and is not one anyway.
  for (const m of t.matchAll(PHONE_RUN)) {
    const run = m[0].trim()
    if (ISO_DATE.test(run)) continue
    const digits = run.replace(/\D/g, "").length
    if (digits >= (run.startsWith("+") ? 8 : 9))
      hits.push({ kind: "phone", sample: mask(run) })
  }

  for (const m of t.matchAll(PIN))
    hits.push({ kind: "pin", sample: mask(m[1]!) })

  // A standalone 5–6 digit number is a login code. Digits that are part of a
  // longer run (a phone) were already reported above.
  for (const m of t.matchAll(CODE)) {
    if (hits.some((h) => h.kind === "phone")) continue
    hits.push({ kind: "code", sample: mask(m[0]) })
  }

  // `allow`: names that may appear (the team's own public names in docs).
  const allowed = new Set(
    (options.allow ?? []).map((n) => nameTokens(n).join(" "))
  )
  const roster = (options.roster ?? [])
    .map((n) => nameTokens(n))
    .filter((parts) => parts.length > 1 || (parts[0]?.length ?? 0) >= 3)
    .filter((parts) => !(parts.length === 1 && COMMON_WORDS.has(parts[0]!)))
    .filter((parts) => !allowed.has(parts.join(" ")))
  if (roster.length) {
    const words = nameTokens(t)
    const seen = new Set<string>()
    for (const parts of roster) {
      const key = parts.join(" ")
      if (seen.has(key)) continue
      for (let i = 0; i + parts.length <= words.length; i++) {
        const ok = parts.every((p, j) => {
          const w = words[i + j]!
          if (w === p) return true
          // «لمحمد» is «محمد» with a prefix — only on the first word.
          return (
            j === 0 &&
            w.length === p.length + 1 &&
            AR_PREFIX.test(w) &&
            w.endsWith(p)
          )
        })
        if (ok) {
          hits.push({ kind: "name", sample: key })
          seen.add(key)
          break
        }
      }
    }
  }

  return { ok: hits.length === 0, hits }
}
