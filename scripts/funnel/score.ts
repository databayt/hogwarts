/**
 * Fit score census (hogwarts#594).
 *
 *   pnpm crm:funnel-score           dry: the distribution of the target population, no names
 *   pnpm crm:funnel-score --apply   PATCH fitScore + scoredAt on every target company
 *
 * Weights live in src/lib/funnel/score.ts. Needs the `fitScore` / `scoredAt`
 * fields: run scripts/crm/seed-funnel-fields.ts first.
 */
import { twentyClient } from "../crm/twenty-rest"
import { fitScores, type FitCompany } from "./fit"
import { flag, loadEnv } from "./lib"
import { isTarget } from "./queue"
import { loadHold } from "./store"

loadEnv()
const APPLY = flag("apply")

async function main() {
  const t = twentyClient()
  console.log("Reading companies from Twenty …")
  const all = (await t.all("companies")) as unknown as FitCompany[]
  const hold = loadHold()
  const scores = fitScores(all, hold)
  const target = all.filter((c) => isTarget(c, hold))

  const tiers: Record<string, number> = { A: 0, B: 0, C: 0 }
  const buckets = new Array<number>(10).fill(0)
  for (const c of target) {
    const s = scores.get(c.id)!
    tiers[s.tier]++
    buckets[Math.min(9, Math.floor(s.score / 10))]++
  }
  console.log(`\n═══ Fit score — ${target.length} target schools of ${all.length} companies ═══`)
  console.log(`  tiers: A ${tiers.A} · B ${tiers.B} · C ${tiers.C}`)
  buckets.forEach((n, i) =>
    console.log(
      `  ${String(i * 10).padStart(3)}–${i === 9 ? "100" : String(i * 10 + 9).padStart(3)}  ${String(n).padStart(5)}  ${"█".repeat(Math.ceil((n / Math.max(1, target.length)) * 60))}`
    )
  )
  if (!APPLY) {
    console.log("\n  Dry run. --apply writes fitScore + scoredAt on each target company.")
    return
  }
  const at = new Date().toISOString()
  let done = 0
  for (const c of target) {
    await t.rest("PATCH", `companies/${c.id}`, {
      fitScore: scores.get(c.id)!.score,
      scoredAt: at,
    })
    if (++done % 200 === 0) console.log(`  … ${done}/${target.length}`)
  }
  console.log(`\n  scored ${done} companies at ${at}`)
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  }
)
