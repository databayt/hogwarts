/**
 * The outreach loop's settings (kun's loop card), read by both clocks:
 * clock.ts (WhatsApp) and email-clock.ts.
 */
import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { parseClockConfig, type ClockConfig } from "@/lib/funnel/clock"

import { flag } from "./lib"
import { STATE_DIR } from "./store"

const DRY = flag("dry")
const CONFIG_COPY = join(STATE_DIR, "clock-config.json")

export const readJson = <T>(f: string): T | null => {
  try {
    return JSON.parse(readFileSync(f, "utf8")) as T
  } catch {
    return null
  }
}

function machineToken(): string {
  const env = (process.env.KUN_MACHINE_TOKEN ?? "").trim()
  if (env) return env
  const login = process.env.KUN_LOGIN || "abdout"
  try {
    return execFileSync(
      "/usr/bin/security",
      ["find-generic-password", "-s", "org.databayt.kun.machine", "-a", `${login}/KUN_MACHINE_TOKEN`, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim()
  } catch {
    return ""
  }
}

/** The loop settings for one network; the last good copy when kun cannot be reached. */
export async function readConfig(network: "whatsapp" | "email" = "whatsapp", brand = "hogwarts"): Promise<ClockConfig | null> {
  try {
    const res = await fetch(`${process.env.KUN_API || "https://kun.databayt.org"}/api/machine/loops/outreach/config`, {
      headers: { authorization: `Bearer ${machineToken()}` },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`http ${res.status}`)
    const doc: unknown = await res.json()
    const c = parseClockConfig(doc, brand, network)
    if (!c) throw new Error("unexpected shape")
    if (!DRY) {
      mkdirSync(STATE_DIR, { recursive: true })
      writeFileSync(CONFIG_COPY, JSON.stringify(doc))
    }
    return c
  } catch (e) {
    console.log(`  settings: ${e instanceof Error ? e.message : e}; using the last copy`)
    return parseClockConfig(readJson(CONFIG_COPY), brand, network)
  }
}
