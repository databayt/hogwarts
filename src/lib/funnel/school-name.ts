// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
/**
 * A CRM school name as a message should say it. The CRM keeps names as they
 * were found (English, both scripts at once, a branch, stray marks); an Arabic
 * message wants the Arabic name. Rules only, never a guess: an English name
 * with a word the glossary does not hold stays as it is.
 *
 * The Machine app's preview keeps the same rules
 * (src/components/sales/school-name.ts there): change both.
 */

const WORDS: Record<string, string> = {
  khartoum: "الخرطوم",
  omdurman: "أم درمان",
  bahri: "بحري",
  portsudan: "بورتسودان",
  kassala: "كسلا",
  atbara: "عطبرة",
  nile: "النيل",
  sudan: "السودان",
  sudanese: "السودانية",
  international: "انترناشونل",
  british: "البريطانية",
  american: "الأمريكية",
  modern: "الحديثة",
  private: "الخاصة",
  model: "النموذجية",
  high: "العليا",
}
const KINDS: Record<string, string> = {
  school: "مدارس",
  schools: "مدارس",
  academy: "أكاديمية",
}

const ARABIC = /[؀-ۿ]/

const tidy = (s: string) =>
  s
    .replace(/[‎‏‪-‮⁦-⁩]/g, "")
    .replace(/[_|]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–—,،:()]+|[\s\-–—,،:()]+$/g, "")

/** "Khartoum International School Alfayha branch" → "مدارس الخرطوم انترناشونل". */
function translated(name: string): string | null {
  const words = name.toLowerCase().replace("port sudan", "portsudan").split(" ")
  const at = words.findIndex((w) => w in KINDS)
  if (at < 0) return null
  const rest = words.slice(at + 1)
  // After "school" only a branch may follow ("Alfayha branch"): a branch is not part of the name, anything longer is.
  if (rest.length && !(rest.length <= 2 && /^(branch|campus)$/.test(rest[rest.length - 1])))
    return null
  const own = words.slice(0, at).map((w) => WORDS[w])
  if (!own.length || own.some((w) => !w)) return null
  return [KINDS[words[at]], ...own].join(" ")
}

export function schoolName(raw: string, lang: "ar" | "en"): string {
  const name = tidy(raw)
  const branch = /\s+(?:[-–—]\s*)?[A-Za-z]+\s+(?:branch|campus)$/i
  if (lang === "en") return tidy(name.replace(branch, "")) || raw
  if (!ARABIC.test(name)) return translated(name) ?? name
  // A Latin name before or after the Arabic one repeats it; inside it, it is part of the name.
  const edged = tidy(
    name
      .replace(/^[^\u0600-\u06FF]*[A-Za-z][^\u0600-\u06FF]*/, "")
      .replace(/[^\u0600-\u06FF]*[A-Za-z][^\u0600-\u06FF]*$/, "")
  )
  const arabic = (edged.split(" ").length >= 2 ? edged : name)
    .replace(/\s+[-–—]?\s*فرع\s.*$/, "")
    .replace(/(^|\s)مدراس(?=\s|$)/g, "$1مدارس")
    .replace(/(^|\s)اكاديمية(?=\s|$)/g, "$1أكاديمية")
  return arabic || name
}
