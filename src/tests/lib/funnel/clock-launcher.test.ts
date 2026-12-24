// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, describe, expect, it, vi } from "vitest"

import { main, schtasksCreateArgs, windowsWrapper } from "../../../../scripts/funnel/clock.mjs"

const made: string[] = []
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), "clock-"))
  made.push(d)
  return d
}
afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })))

function setup(env: Record<string, string>, codes: Record<string, number> = {}, platform = "linux") {
  const calls: string[] = []
  const home = temp()
  const run = vi.fn((_cmd: string, args: string[]) => {
    const step = args.slice(2).join(" ").replace("scripts/funnel/", "")
    calls.push(step)
    return { code: codes[step] ?? 0, out: "" }
  })
  const deps = {
    run,
    env: { TWENTY_API_KEY: "k", ...env },
    platform,
    home,
    repo: temp(),
    node: "node",
    say: () => {},
    fetcher: (async () => new Response("", { status: 200 })) as unknown as typeof fetch,
  }
  return { deps, calls, home }
}

describe("clock launcher", () => {
  it("shared: take, pull, clocks, push, release", async () => {
    const { deps, calls, home } = setup({ SALES_SHARED: "1" })
    expect(await main(["--tick"], deps)).toBe(0)
    expect(calls).toEqual([
      "shared-sync.ts take",
      "shared-sync.ts pull",
      "clock.ts",
      "business-clock.ts",
      "email-clock.ts",
      "shared-sync.ts take",
      "shared-sync.ts push",
      "shared-sync.ts release",
    ])
    expect(existsSync(join(home, ".claude", ".outreach-clock.lock"))).toBe(false)
  })

  it("on Windows reads the replies first, and not again within 25 minutes", async () => {
    const step = "inbox.ts --mailbox=sales@databayt.org --apply"
    const { deps, calls } = setup({ SALES_SHARED: "1" }, {}, "win32")
    await main(["--tick"], deps)
    expect(calls.indexOf(step)).toBeGreaterThan(calls.indexOf("shared-sync.ts pull"))
    expect(calls.indexOf(step)).toBeLessThan(calls.indexOf("email-clock.ts"))
    const dir = join(deps.repo, "scripts/crm/.data/funnel-loop")
    mkdirSync(dir, { recursive: true })
    const stamp = (min: number) =>
      writeFileSync(join(dir, "inbox-imap.json"), JSON.stringify({ last: new Date(Date.now() - min * 60_000).toISOString() }))
    stamp(5)
    calls.length = 0
    await main(["--tick"], deps)
    expect(calls).not.toContain(step)
    stamp(30)
    await main(["--tick"], deps)
    expect(calls).toContain(step)
  })

  it("never runs the WhatsApp clock on Windows", async () => {
    const { deps, calls } = setup({ SALES_SHARED: "1" }, {}, "win32")
    await main(["--tick"], deps)
    expect(calls.some((c) => c.startsWith("clock.ts"))).toBe(false)
    expect(calls).toContain("email-clock.ts")
  })

  it("exits 0 and runs nothing while the other computer holds the lease", async () => {
    const { deps, calls } = setup({ SALES_SHARED: "1" }, { "shared-sync.ts take": 3 })
    expect(await main(["--tick"], deps)).toBe(0)
    expect(calls).toEqual(["shared-sync.ts take"])
  })

  it("sends nothing when the lease or the pull fails, and still releases", async () => {
    const no = setup({ SALES_SHARED: "1" }, { "shared-sync.ts take": 1 })
    expect(await main(["--tick"], no.deps)).toBe(1)
    expect(no.calls).toEqual(["shared-sync.ts take"])
    const bad = setup({ SALES_SHARED: "1" }, { "shared-sync.ts pull": 1 })
    expect(await main(["--tick"], bad.deps)).toBe(1)
    expect(bad.calls).toEqual(["shared-sync.ts take", "shared-sync.ts pull", "shared-sync.ts release"])
  })

  it("unshared and dry runs touch no lease; Windows will not tick unshared", async () => {
    const off = setup({})
    await main(["--tick"], off.deps)
    expect(off.calls).toEqual(["clock.ts", "email-clock.ts"])
    const dry = setup({ SALES_SHARED: "1" })
    await main(["--dry"], dry.deps)
    expect(dry.calls).toEqual(["clock.ts --dry", "business-clock.ts --dry", "email-clock.ts --dry"])
    const win = setup({}, {}, "win32")
    expect(await main(["--tick"], win.deps)).toBe(1)
    expect(win.calls).toEqual([])
  })

  it("a dry run on Windows pulls the batches first, and never takes the lease or pushes", async () => {
    const { deps, calls } = setup({ SALES_SHARED: "1" }, {}, "win32")
    expect(await main(["--dry"], deps)).toBe(0)
    expect(calls).toEqual(["shared-sync.ts pull", "email-clock.ts --dry"])
    const bad = setup({ SALES_SHARED: "1" }, { "shared-sync.ts pull": 1 }, "win32")
    expect(await main(["--dry"], bad.deps)).toBe(1)
    expect(bad.calls).toEqual(["shared-sync.ts pull"])
  })

  it("waits when the CRM does not answer, and while another run holds the lock", async () => {
    const down = setup({ SALES_SHARED: "1" })
    down.deps.fetcher = (async () => Promise.reject(new Error("down"))) as unknown as typeof fetch
    expect(await main(["--tick"], down.deps)).toBe(0)
    expect(down.calls).toEqual([])
    const locked = setup({ SALES_SHARED: "1" })
    mkdirSync(join(locked.home, ".claude", ".outreach-clock.lock"), { recursive: true })
    expect(await main(["--tick"], locked.deps)).toBe(0)
    expect(locked.calls).toEqual([])
  })

  it("builds the schtasks lines, with a space in the path", async () => {
    const run = vi.fn(() => ({ code: 0, out: "" }))
    const written: Record<string, string> = {}
    const fsx = {
      mkdirSync: () => {},
      rmSync: () => {},
      writeFileSync: (f: string, c: string) => void (written[f] = c),
    }
    const deps = {
      run,
      fsx: fsx as unknown as typeof import("node:fs"),
      platform: "win32",
      home: "C:\\Users\\A B",
      repo: "C:\\code\\my repo",
      node: "C:\\Program Files\\nodejs\\node.exe",
      say: () => {},
    }
    const wrapper = "C:\\Users\\A B\\.claude\\state\\sales\\hogwarts\\outreach-clock.cmd"
    await main(["--install"], deps)
    expect(run).toHaveBeenLastCalledWith("schtasks", [
      "/Create", "/TN", "Kun outreach clock", "/TR", `"${wrapper}"`, "/SC", "MINUTE", "/MO", "3", "/IT", "/RL", "LIMITED", "/F",
    ])
    expect(schtasksCreateArgs(wrapper)[4]).toBe(`"${wrapper}"`)
    expect(written[wrapper]).toContain('cd /d "C:\\code\\my repo"')
    expect(written[wrapper]).toContain('"C:\\Program Files\\nodejs\\node.exe" "C:\\code\\my repo\\scripts\\funnel\\clock.mjs" --tick')
    await main(["--status"], deps)
    expect(run).toHaveBeenLastCalledWith("schtasks", ["/Query", "/TN", "Kun outreach clock"])
    await main(["--uninstall"], deps)
    expect(run).toHaveBeenLastCalledWith("schtasks", ["/Delete", "/TN", "Kun outreach clock", "/F"])
  })

  it("refuses a path that would change the .cmd, and does not schedule off Windows", async () => {
    expect(() => windowsWrapper({ node: "n", script: "s", repo: "a%b", log: "l" })).toThrow()
    const mac = setup({}, {}, "darwin")
    expect(await main(["--install"], mac.deps)).toBe(64)
    expect(mac.deps.run).not.toHaveBeenCalled()
  })

  it("keeps secrets out of the source", () => {
    expect(readFileSync(join(process.cwd(), "scripts/funnel/clock.mjs"), "utf8")).not.toMatch(/Bearer|api[_-]?key\s*=\s*["']\w/i)
  })
})
