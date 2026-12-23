/**
 * The next due message for one school, rendered — read-only. The Machine app
 * shows it (and the wa.me link it builds from the school's number) to the
 * person who sends it.
 *
 *   tsx scripts/funnel/render.ts --company=<id>
 *
 * ONE JSON line:
 *   {"ok":true,"wave":"w2","approved":true,"lane":"whatsapp","variantId":"wa-ar@2",
 *    "touch":1|2,"text":"<body>"}                      (+ "subject" for email)
 *   {"ok":true,"approved":false,"wave":"w2"|null,"why":"…"}   not in an approved wave
 *   {"ok":true,"approved":true,"wave":"w2","due":false,"next":"wait|draft|stop","why":"…"}
 *   {"ok":false,"error":"…"}  exit 1
 *
 * Touch 1 is the opener while the ledger holds no touch of the school; touch 2
 * is the follow-up once the schedule says it is due. Both are re-checked
 * against the wave approval's body hashes, so a rendered text is always one
 * the owner said yes to. Contact data is never printed.
 */
import { nextAction, touchTimes } from "@/lib/funnel/followup"
import { personalOf } from "@/lib/funnel/personal"
import { checkApproval, checkFollowUp } from "@/lib/funnel/proposal"
import { renderVariant, videoUrlOf } from "@/lib/funnel/waves"

import { twentyClient } from "../crm/twenty-rest"
import { argv, DECK_URL, loadEnv, railOf, toE164 } from "./lib"
import type { Company } from "./queue"
import {
  findProposalWave,
  findWave,
  loadLedger,
  loadMedia,
  loadProposal,
  loadVariants,
  renderEnv,
} from "./store"

const out = (o: Record<string, unknown>) => console.log(JSON.stringify(o))

async function main() {
  loadEnv()
  const id = argv("company")
  if (!id) throw new Error("--company=<id> is required")
  const wave = findWave(id) ?? findProposalWave(id)
  if (!wave)
    return out({ ok: true, approved: false, wave: null, why: "not in any wave" })
  const proposal = loadProposal(wave)
  if (!proposal?.approved)
    return out({ ok: true, approved: false, wave, why: `wave ${wave} is not approved` })

  // A drawn wave has a proposal before it has a ledger row: that is touch 1.
  const prow = proposal.rows.find((r) => r.companyId === id)
  const row = loadLedger(wave).rows.find((r) => r.companyId === id) ?? {
    companyId: id,
    name: "",
    lane: prow?.lane ?? "whatsapp",
    seg: prow?.segment ?? "",
    to: "",
    variant: prow?.variantId ?? "",
    at: new Date().toISOString(),
    status: "queued" as const,
    events: [],
  }
  const variants = loadVariants()
  const env = renderEnv(DECK_URL)
  const act = nextAction(row, new Date())
  const opener = touchTimes(row).size === 0 && act.kind === "wait" && act.until === null

  let touch: number
  let g: { ok: true; variant: (typeof variants)[number] } | { ok: false; why: string }
  if (opener) {
    touch = 1
    const c = checkApproval(proposal, id, variants, env)
    g = c.ok
      ? { ok: true, variant: variants.find((v) => v.id === c.variantId)! }
      : c
  } else if (act.kind === "touch") {
    touch = act.n
    g = checkFollowUp(proposal, id, act.n, variants, env)
  } else {
    return out({
      ok: true,
      approved: true,
      wave,
      due: false,
      next: act.kind,
      why: act.kind === "stop" ? act.reason : act.kind === "wait" ? act.reason : `touch ${act.n} is a draft for a person`,
    })
  }
  if (!g.ok) return out({ ok: true, approved: false, wave, why: g.why })

  const res = (await twentyClient().rest("GET", `companies/${id}`)) as {
    data?: { company?: Partial<Company> }
  }
  const co = res?.data?.company ?? {}
  const school = co.name ?? row.name
  const m = renderVariant(g.variant, {
    school,
    ...personalOf(co, railOf(co.country, toE164(co.schoolPhone, co.country))),
    deck: DECK_URL,
    phone: env.phone,
    video: videoUrlOf(g.variant, loadMedia()),
  })
  out({
    ok: true,
    wave,
    approved: true,
    lane: row.lane,
    variantId: g.variant.id,
    touch,
    ...(m.subject ? { subject: m.subject } : {}),
    text: m.text,
  })
}

main().then(
  () => process.exit(0),
  (e) => {
    out({ ok: false, error: e instanceof Error ? e.message : "failed" })
    process.exit(1)
  }
)
