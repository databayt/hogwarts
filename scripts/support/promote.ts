// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Nightly promotion: the MDX guide stays canonical, so every global LIVE
 * support entry that names a guide is written into it, then marked PROMOTED.
 * For each entry: a bullet under the guide's Troubleshooting section (en + ar,
 * created before "Related" when missing), its keywords added to the
 * frontmatter, one case appended to scripts/chatbot/eval-set.json, then
 * scripts/build-support-index.mjs regenerates the bot's index.
 *
 *   npx tsx -r dotenv/config -r ./scripts/_server-only-shim.cjs \
 *     scripts/support/promote.ts [--dry-run | --apply]
 *
 * Dry run is the default. Never commits: a person (or the nightly job) reviews
 * the diff and lands it. If the index build fails, the files are restored and
 * nothing is marked.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { db } from "@/lib/db"
import { normalize, SUPPORT_TOPICS } from "@/components/chatbot/support"

// Run from the repo root (the documented way).
const ROOT = `${process.cwd()}/`
type Lang = "en" | "ar"
const guideFile = (lang: Lang, slug: string) =>
  join(ROOT, "content", `docs-${lang}`, "support", `${slug}.mdx`)
const EVAL_SET = join(ROOT, "scripts/chatbot/eval-set.json")

const TROUBLE: Record<Lang, RegExp> = {
  en: /^##\s+Troubleshooting\b/,
  ar: /^##\s+حل المشكلات/,
}
const TROUBLE_HEAD: Record<Lang, string> = {
  en: "## Troubleshooting",
  ar: "## حل المشكلات",
}
const RELATED: Record<Lang, RegExp> = {
  en: /^##\s+Related\b/,
  ar: /^##\s+أدلة ذات صلة/,
}
const QUOTES: Record<Lang, [string, string]> = {
  en: ["\u201C", "\u201D"],
  ar: ["\u00AB", "\u00BB"],
}

const hasArabic = (s: string) => /[\u0600-\u06FF]/.test(s)
/** MDX would read these as JSX / expressions: such an entry is skipped. */
const mdxUnsafe = (s: string) => /[<>{}]/.test(s)

interface Entry {
  id: string
  guideSlug: string
  symptom: string
  keywords: string[]
  answerAr: string
  answerEn: string
}

/** One line: «lead»: answer. The lead is the symptom, when it is this language. */
export function bullet(lang: Lang, e: Entry): string {
  const answer = (lang === "ar" ? e.answerAr : e.answerEn)
    .replace(/\s*\n\s*/g, " ")
    .trim()
  const [open, close] = QUOTES[lang]
  const lead = hasArabic(e.symptom) === (lang === "ar") ? e.symptom.trim() : ""
  return lead ? `- **${open}${lead}${close}**: ${answer}` : `- ${answer}`
}

/** Append `line` under the Troubleshooting heading, creating the section. */
export function addBullet(mdx: string, lang: Lang, line: string): string {
  if (mdx.includes(line)) return mdx
  const lines = mdx.split("\n")
  const at = lines.findIndex((l) => TROUBLE[lang].test(l))
  if (at === -1) {
    const rel = lines.findIndex((l) => RELATED[lang].test(l))
    const block = [TROUBLE_HEAD[lang], "", line, ""]
    if (rel !== -1) lines.splice(rel, 0, ...block)
    else {
      while (lines.length && lines[lines.length - 1]!.trim() === "") lines.pop()
      lines.push("", ...block.slice(0, 3), "")
    }
    return lines.join("\n")
  }
  let end = lines.findIndex((l, i) => i > at && /^##\s/.test(l))
  if (end === -1) end = lines.length
  let last = end - 1
  while (last > at && lines[last]!.trim() === "") last--
  lines.splice(last + 1, 0, line)
  return lines.join("\n")
}

/** Add keywords to the frontmatter's one-line `keywords: [...]`. */
export function addKeywords(mdx: string, add: string[]): string {
  const m = mdx.match(/^keywords:\s*(\[.*\])\s*$/m)
  if (!m) return mdx
  let list: string[]
  try {
    list = JSON.parse(m[1]!) as string[]
  } catch {
    return mdx
  }
  const have = new Set(list.map(normalize))
  for (const k of add) {
    if (k.trim() && !have.has(normalize(k))) {
      list.push(k.trim())
      have.add(normalize(k))
    }
  }
  const line = `keywords: [${list.map((k) => JSON.stringify(k)).join(", ")}]`
  return mdx.replace(m[0], line)
}

function main() {
  const apply = process.argv.includes("--apply")
  if (apply && process.argv.includes("--dry-run"))
    throw new Error("--apply and --dry-run are opposites")
  return run(apply)
}

async function run(apply: boolean) {
  const rows = await db.supportEntry.findMany({
    where: { status: "LIVE", schoolId: null, guideSlug: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  })
  const entries: Entry[] = []
  for (const r of rows) {
    const why = !SUPPORT_TOPICS.some((t) => t.slug === r.guideSlug)
      ? `guide "${r.guideSlug}" is not in the index`
      : !existsSync(guideFile("en", r.guideSlug!)) ||
          !existsSync(guideFile("ar", r.guideSlug!))
        ? "a guide file is missing"
        : mdxUnsafe(r.answerAr + r.answerEn + r.symptom)
          ? "text has < > { } (unsafe in MDX): edit it, then retry"
          : ""
    if (why) console.warn(`skip ${r.id}: ${why}`)
    else entries.push({ ...r, guideSlug: r.guideSlug! })
  }
  console.log(
    `${apply ? "APPLY" : "DRY RUN"}: ${entries.length} entr${entries.length === 1 ? "y" : "ies"} to promote`
  )
  if (!entries.length) return

  const original = new Map<string, string>()
  const next = new Map<string, string>()
  const read = (path: string) => {
    if (!next.has(path)) {
      const text = readFileSync(path, "utf8")
      original.set(path, text)
      next.set(path, text)
    }
    return next.get(path)!
  }

  const evalCases = JSON.parse(read(EVAL_SET)) as Array<{ id: string }>
  const topic = (slug: string) => SUPPORT_TOPICS.find((t) => t.slug === slug)!
  const summary: string[] = []

  for (const e of entries) {
    for (const lang of ["en", "ar"] as const) {
      const path = guideFile(lang, e.guideSlug)
      let text = addBullet(read(path), lang, bullet(lang, e))
      text = addKeywords(text, e.keywords)
      next.set(path, text)
    }
    const caseId = `kb-${e.id}`
    if (!evalCases.some((c) => c.id === caseId)) {
      // One question: the symptom, in the language it was written in.
      const role = topic(e.guideSlug).roles?.[0] ?? "admin"
      evalCases.push({
        id: caseId,
        mode: "schoolSupport",
        lang: hasArabic(e.symptom) ? "ar" : "en",
        role,
        question: e.symptom,
        guide: e.guideSlug,
      } as (typeof evalCases)[number])
    }
    summary.push(`  ${e.id} -> ${e.guideSlug}: ${e.symptom.slice(0, 60)}`)
  }
  next.set(EVAL_SET, JSON.stringify(evalCases, null, 2) + "\n")

  const changed = [...next].filter(([p, t]) => t !== original.get(p))
  console.log(summary.join("\n"))
  for (const [p, t] of changed)
    console.log(
      `  would change ${p.replace(ROOT, "")} (${t.split("\n").length - original.get(p)!.split("\n").length >= 0 ? "+" : ""}${t.split("\n").length - original.get(p)!.split("\n").length} lines)`
    )
  if (!apply) {
    console.log(
      "dry run — pass --apply to write, rebuild the index and mark PROMOTED"
    )
    return
  }

  for (const [p, t] of changed) writeFileSync(p, t)
  try {
    execFileSync("node", ["scripts/build-support-index.mjs"], {
      cwd: ROOT,
      stdio: "inherit",
    })
  } catch (error) {
    for (const [p, t] of original) writeFileSync(p, t)
    throw new Error(
      `index build failed — files restored, nothing marked: ${error}`
    )
  }
  await db.supportEntry.updateMany({
    where: { id: { in: entries.map((e) => e.id) } },
    data: { status: "PROMOTED", promotedAt: new Date() },
  })
  console.log(`marked ${entries.length} PROMOTED. Review the diff and commit.`)
}

if (process.argv[1]?.endsWith("promote.ts")) {
  Promise.resolve()
    .then(main)
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    })
    .finally(() => db.$disconnect())
}
