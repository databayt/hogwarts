// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The scrub gate as a CLI, for the kun support loop (kun/scripts/support/loop.mjs).
 * Reads JSON on stdin, prints JSON on stdout. READ-ONLY: it only reads the school's roster.
 *
 *   echo '{"text":"...","schoolId":"<id>"}' | npx tsx -r dotenv/config \
 *     -r ./scripts/_server-only-shim.cjs scripts/support/scrub-cli.ts
 *   -> {"ok":true,"hits":[],"roster":812}
 *
 * Batch form: {"texts":["a","b"],"schoolId":"<id>"} adds "results":[{ok,hits},...]
 * and top-level ok = every text is clean (one roster load for the whole batch).
 *
 * Database: SUPPORT_DATABASE_URL, else Keychain item cf-hogwarts-DATABASE_URL (the production
 * roster, never the local .env database). Exit 0 whenever it could judge; a hit is ok:false, not
 * an error. Exit 1 (and ok:false, error) when it could not judge — callers must fail closed.
 */
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

import { scrub, type ScrubHit } from "@/lib/support/scrub"

interface Input {
  text?: string
  texts?: string[]
  schoolId?: string
}

function dbUrl(): string {
  let u = process.env.SUPPORT_DATABASE_URL ?? ""
  if (!u) {
    try {
      u = execFileSync(
        "security",
        ["find-generic-password", "-s", "cf-hogwarts-DATABASE_URL", "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
      )
    } catch {
      /* fall through */
    }
  }
  u = u.replace(/["\r\n]/g, "").trim()
  if (!u)
    throw new Error(
      "no database URL: set SUPPORT_DATABASE_URL or store Keychain item cf-hogwarts-DATABASE_URL"
    )
  return u
}

async function roster(schoolId: string): Promise<string[]> {
  process.env.DATABASE_URL = dbUrl()
  const { db } = await import("@/lib/db")
  const select = { firstName: true, middleName: true, lastName: true }
  try {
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
  } finally {
    await db.$disconnect()
  }
}

async function main() {
  try {
    const input = JSON.parse(readFileSync(0, "utf8")) as Input
    const texts = Array.isArray(input.texts)
      ? input.texts
      : typeof input.text === "string"
        ? [input.text]
        : null
    if (!texts) throw new Error('stdin must be {"text"|"texts", "schoolId"}')
    if (!input.schoolId)
      throw new Error("schoolId is required (the roster check)")
    const names = await roster(input.schoolId)
    const results = texts.map((t) =>
      scrub(String(t), {
        roster: names,
        allow: Array.isArray(input.allow) ? input.allow.map(String) : [],
      })
    )
    const hits: ScrubHit[] = results.flatMap((r) => r.hits)
    const out: Record<string, unknown> = {
      ok: results.every((r) => r.ok),
      hits,
      roster: names.length,
    }
    if (Array.isArray(input.texts)) out.results = results
    console.log(JSON.stringify(out))
  } catch (error) {
    console.log(
      JSON.stringify({
        ok: false,
        hits: [],
        error: error instanceof Error ? error.message : String(error),
      })
    )
    process.exitCode = 1
  }
}

void main()
