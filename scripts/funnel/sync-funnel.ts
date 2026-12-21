/**
 * Copy kun's funnel file into the sales agent: no agent keeps its own copy of
 * the pitch or the price (kun#555, hogwarts#657).
 *
 *   npx tsx scripts/funnel/sync-funnel.ts            write the copy and its hash
 *   npx tsx scripts/funnel/sync-funnel.ts --check    exit 1 when the copy differs
 *
 * Source: $KUN_DIR/departments/sales/funnel/hogwarts/v<FUNNEL_VERSION>.json
 * (KUN_DIR defaults to ~/kun). Writes src/components/sales-agent/funnel.json
 * (a byte copy) and funnel.sha256 (the sha256 of kun's file). A test fails
 * when the copy no longer matches that hash. Sends nothing, touches no database.
 */
import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const FUNNEL_VERSION = 2
const DIR = join(process.cwd(), "src/components/sales-agent")
const KUN = process.env.KUN_DIR || join(homedir(), "kun")
const SRC = join(
  KUN,
  "departments/sales/funnel/hogwarts",
  `v${FUNNEL_VERSION}.json`
)
const COPY = join(DIR, "funnel.json")
const HASH = join(DIR, "funnel.sha256")

if (!existsSync(SRC)) {
  console.error(`No funnel file at ${SRC}. Set KUN_DIR to a kun checkout.`)
  process.exit(1)
}
const bytes = readFileSync(SRC)
const sha = createHash("sha256").update(bytes).digest("hex")

if (process.argv.includes("--check")) {
  const same =
    existsSync(COPY) &&
    existsSync(HASH) &&
    readFileSync(COPY).equals(bytes) &&
    readFileSync(HASH, "utf8").trim() === sha
  console.log(same ? `funnel copy matches ${sha.slice(0, 12)}` : "funnel copy differs from kun")
  process.exit(same ? 0 : 1)
}

writeFileSync(COPY, bytes)
writeFileSync(HASH, sha + "\n")
console.log(`funnel v${FUNNEL_VERSION} copied from ${SRC} (${sha.slice(0, 12)})`)
