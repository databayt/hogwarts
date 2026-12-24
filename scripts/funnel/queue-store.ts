/**
 * The email queue on disk: scripts/crm/.data/email-queue/ (git-ignored: it holds
 * names and addresses). Every change reads, changes and writes under one lock,
 * so a person's save and the clock's "sent" cannot swallow each other.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { emptyQueue, type BusinessQueue, type Overrides } from "@/lib/funnel/email-queue"

const DIR = join(process.cwd(), "scripts/crm/.data/email-queue")
const BUSINESS = join(DIR, "databayt.json")
const OVERRIDES = join(DIR, "hogwarts.json")
const LOCK = join(DIR, ".lock")

const read = <T>(f: string, none: T): T => (existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as T) : none)
const write = (f: string, v: unknown) => {
  writeFileSync(`${f}.tmp`, JSON.stringify(v, null, 2) + "\n", { mode: 0o600 })
  renameSync(`${f}.tmp`, f)
}

async function locked<T>(work: () => T): Promise<T> {
  mkdirSync(DIR, { recursive: true })
  for (let i = 0; ; i++) {
    try {
      mkdirSync(LOCK)
      break
    } catch {
      // Held for milliseconds; older than 30 s is a crash.
      if (existsSync(LOCK) && Date.now() - statSync(LOCK).mtimeMs > 30_000) rmSync(LOCK, { recursive: true, force: true })
      else if (i > 50) throw new Error("the queue is busy: try again")
      await new Promise((r) => setTimeout(r, 100))
    }
  }
  try {
    return work()
  } finally {
    rmSync(LOCK, { recursive: true, force: true })
  }
}

export const loadBusiness = (): BusinessQueue => read(BUSINESS, emptyQueue())
export const loadOverrides = (): Overrides => read(OVERRIDES, {})

export const changeBusiness = (f: (q: BusinessQueue) => BusinessQueue): Promise<BusinessQueue> =>
  locked(() => {
    const next = f(loadBusiness())
    write(BUSINESS, next)
    return next
  })
export const changeOverrides = (f: (o: Overrides) => Overrides): Promise<Overrides> =>
  locked(() => {
    const next = f(loadOverrides())
    write(OVERRIDES, next)
    return next
  })
