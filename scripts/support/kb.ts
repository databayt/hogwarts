// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The support knowledge base, from the terminal. A solved case becomes a
 * `support_entries` row that the chatbot and the help center read at once, no
 * deploy (src/components/chatbot/knowledge.ts). Writes are dry runs unless
 * `--apply` is passed.
 *
 *   npx tsx -r dotenv/config -r ./scripts/_server-only-shim.cjs \
 *     scripts/support/kb.ts <cmd> [flags]
 *
 *   add --file entry.json [--roster-school <id>] [--apply]
 *   list [--status LIVE|RETIRED|PROMOTED] [--school <id>]
 *   retire <id> [--apply]
 *   promoted <id...> [--apply]
 *
 * entry.json: { symptom, keywords[], answerAr, answerEn, guideSlug?, schoolId?,
 * source?, createdBy? }. Every text is scrubbed (src/lib/support/scrub.ts) —
 * phones, emails, login codes, PINs and the roster's names — and a hit refuses
 * the write. The roster is the entry's school's people; for a global entry
 * written from one school's case, pass `--roster-school <that school's id>`.
 */
import { readFileSync } from "node:fs"

import { db } from "@/lib/db"
import { scrub, type ScrubHit } from "@/lib/support/scrub"
import { SUPPORT_TOPICS } from "@/components/chatbot/support"

type Flags = Record<string, string | true>

function parseArgs(argv: string[]): {
  cmd: string
  rest: string[]
  flags: Flags
} {
  const [cmd = "", ...tail] = argv
  const flags: Flags = {}
  const rest: string[] = []
  for (let i = 0; i < tail.length; i++) {
    const a = tail[i]!
    if (a.startsWith("--")) {
      const next = tail[i + 1]
      if (next !== undefined && !next.startsWith("--")) {
        flags[a.slice(2)] = next
        i++
      } else flags[a.slice(2)] = true
    } else rest.push(a)
  }
  return { cmd, rest, flags }
}

const str = (v: string | true | undefined) =>
  typeof v === "string" ? v : undefined

/** Full names, middle-name variants and given names of a school's people. */
export async function rosterFor(schoolId: string): Promise<string[]> {
  const select = { firstName: true, middleName: true, lastName: true }
  const [students, teachers, guardians] = await Promise.all([
    db.student.findMany({ where: { schoolId }, select }),
    db.teacher.findMany({ where: { schoolId }, select }),
    db.guardian.findMany({ where: { schoolId }, select }),
  ])
  const names = new Set<string>()
  for (const p of [...students, ...teachers, ...guardians]) {
    const first = p.firstName?.trim()
    const last = p.lastName?.trim()
    if (first) names.add(first)
    if (first && last) names.add(`${first} ${last}`)
    if (first && p.middleName?.trim() && last)
      names.add(`${first} ${p.middleName.trim()} ${last}`)
  }
  return [...names]
}

interface EntryFile {
  symptom: string
  keywords: string[]
  answerAr: string
  answerEn: string
  guideSlug?: string
  schoolId?: string
  source?: string
  createdBy?: string
}

function readEntry(path: string): EntryFile {
  const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<EntryFile>
  const problems: string[] = []
  if (!raw.symptom?.trim()) problems.push("symptom is required")
  else if (raw.symptom.length > 300) problems.push("symptom is over 300 chars")
  if (!raw.answerAr?.trim()) problems.push("answerAr is required")
  if (!raw.answerEn?.trim()) problems.push("answerEn is required")
  if (
    !Array.isArray(raw.keywords) ||
    !raw.keywords.length ||
    raw.keywords.some((k) => typeof k !== "string" || !k.trim())
  )
    problems.push("keywords must be a non-empty array of strings")
  if (raw.source && raw.source.length > 200)
    problems.push("source is over 200 chars")
  if (raw.guideSlug && !SUPPORT_TOPICS.some((t) => t.slug === raw.guideSlug))
    problems.push(`guideSlug "${raw.guideSlug}" is not a guide`)
  if (problems.length) throw new Error(`${path}: ${problems.join("; ")}`)
  return raw as EntryFile
}

async function add(flags: Flags) {
  const file = str(flags.file)
  if (!file) throw new Error("add needs --file <json>")
  const entry = readEntry(file)
  const rosterSchool = str(flags["roster-school"]) ?? entry.schoolId
  const roster = rosterSchool ? await rosterFor(rosterSchool) : []

  const fields: Array<[string, string]> = [
    ["symptom", entry.symptom],
    ["answerAr", entry.answerAr],
    ["answerEn", entry.answerEn],
    ...entry.keywords.map((k, i): [string, string] => [`keywords[${i}]`, k]),
  ]
  const refused: Array<{ field: string; hit: ScrubHit }> = []
  for (const [field, text] of fields)
    for (const hit of scrub(text, { roster }).hits) refused.push({ field, hit })

  console.log(
    `scrubbed against ${roster.length} roster names${
      rosterSchool
        ? ` (school ${rosterSchool})`
        : " (no roster: pass --roster-school for a global entry)"
    }`
  )
  if (refused.length) {
    for (const { field, hit } of refused)
      console.error(`  REFUSED ${field}: ${hit.kind} (${hit.sample})`)
    process.exitCode = 1
    return
  }
  const data = {
    schoolId: entry.schoolId ?? null,
    guideSlug: entry.guideSlug ?? null,
    symptom: entry.symptom.trim(),
    keywords: entry.keywords.map((k) => k.trim()),
    answerAr: entry.answerAr.trim(),
    answerEn: entry.answerEn.trim(),
    source: entry.source ?? null,
    createdBy: entry.createdBy ?? null,
  }
  if (!flags.apply) {
    console.log("dry run — would create:", JSON.stringify(data, null, 2))
    console.log("pass --apply to write it")
    return
  }
  const row = await db.supportEntry.create({ data })
  console.log(
    `created ${row.id} (LIVE, ${row.schoolId ? "school " + row.schoolId : "global"})`
  )
}

async function list(flags: Flags) {
  const status = str(flags.status)?.toUpperCase()
  if (status && !["LIVE", "RETIRED", "PROMOTED"].includes(status))
    throw new Error("--status is LIVE, RETIRED or PROMOTED")
  const rows = await db.supportEntry.findMany({
    where: {
      ...(status ? { status: status as "LIVE" | "RETIRED" | "PROMOTED" } : {}),
      ...(str(flags.school) ? { schoolId: str(flags.school) } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  })
  for (const r of rows)
    console.log(
      [
        r.id,
        r.status,
        r.schoolId ?? "global",
        r.guideSlug ?? "-",
        r.createdAt.toISOString().slice(0, 10),
        r.symptom.slice(0, 70),
      ].join("  ")
    )
  console.log(`${rows.length} entr${rows.length === 1 ? "y" : "ies"}`)
}

async function setStatus(
  ids: string[],
  status: "RETIRED" | "PROMOTED",
  flags: Flags
) {
  if (!ids.length)
    throw new Error(
      `${status === "RETIRED" ? "retire" : "promoted"} needs an id`
    )
  const found = await db.supportEntry.findMany({
    where: { id: { in: ids } },
    select: { id: true, status: true, symptom: true },
  })
  const missing = ids.filter((id) => !found.some((f) => f.id === id))
  if (missing.length) throw new Error(`no such entry: ${missing.join(", ")}`)
  for (const f of found)
    console.log(`${f.id}  ${f.status} -> ${status}  ${f.symptom.slice(0, 60)}`)
  if (!flags.apply) {
    console.log("dry run — pass --apply to write")
    return
  }
  await db.supportEntry.updateMany({
    where: { id: { in: ids } },
    data: {
      status,
      ...(status === "PROMOTED" ? { promotedAt: new Date() } : {}),
    },
  })
  console.log("done")
}

async function main() {
  const { cmd, rest, flags } = parseArgs(process.argv.slice(2))
  try {
    if (cmd === "add") await add(flags)
    else if (cmd === "list") await list(flags)
    else if (cmd === "retire")
      await setStatus(rest.slice(0, 1), "RETIRED", flags)
    else if (cmd === "promoted") await setStatus(rest, "PROMOTED", flags)
    else {
      console.error(
        "usage: kb.ts add --file <json> [--roster-school <id>] [--apply] | list [--status S] [--school id] | retire <id> [--apply] | promoted <id...> [--apply]"
      )
      process.exitCode = 2
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  } finally {
    await db.$disconnect()
  }
}

// Importable for tests; runs only as the entry point.
if (process.argv[1]?.endsWith("kb.ts")) void main()
