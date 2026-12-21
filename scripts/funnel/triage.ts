/**
 * Mail triage (hogwarts#652): read sales@ and hi@, label each message, link a
 * CRM record, and put a suggested answer in that mailbox's Drafts. A person
 * sends it; nothing is ever sent from here.
 *
 *   pnpm tsx scripts/funnel/triage.ts                       dry run: reads, classifies, writes NOTHING
 *   pnpm tsx scripts/funnel/triage.ts --apply               appends drafts and writes the index
 *   pnpm tsx scripts/funnel/triage.ts --hours=72            how far back (default 72)
 *   pnpm tsx scripts/funnel/triage.ts --limit=5             drafts per run (default 5)
 *   pnpm tsx scripts/funnel/triage.ts --mailbox=hi@databayt.org
 *   pnpm tsx scripts/funnel/triage.ts --reset-auth=<mailbox>   clear a recorded login refusal
 *
 * Safety:
 *  - INBOX is opened read-only (EXAMINE) and read with BODY.PEEK: no message is
 *    marked, moved or deleted. The only write is the Drafts append, with --apply.
 *  - One login per mailbox per run. A refused login stops that mailbox and is
 *    recorded in the index (`mailboxes.<mb>.authFailed`); later runs skip it
 *    until a person fixes the password and runs --reset-auth. Never retried.
 *  - One draft per message, ever: the index is keyed by mailbox|Message-ID, and
 *    a message is skipped when Sent already holds a reply to it or Drafts
 *    already holds a draft for it.
 *  - Passwords come from the Keychain only (keychainPassword) and are never printed.
 *  - Console output is counts only: no name, address or subject.
 *  - The model runs through ~/.claude/bin/kun-claude.sh with no tools; exit 75
 *    (capped or parked) stops model use for the run and the rest stay pending.
 *
 * The index, read by the Machine app: scripts/crm/.data/mail-triage.json
 * (git-ignored). No message text in it.
 *
 *   {
 *     "version": 1,
 *     "updatedAt": ISO,
 *     "mailboxes": { "<mailbox>": { "lastRunAt"?: ISO, "authFailed"?: true, "authFailedAt"?: ISO } },
 *     "items": {
 *       "<mailbox>|<message-id lowercased, no brackets>": {
 *         "mailbox": string,
 *         "messageId": string,          // as received; "" when the message had none
 *         "uid": number,                // IMAP UID in INBOX
 *         "label": "school-reply" | "lead" | "support" | "funding" | "opportunity" | "admin" | "junk" | null,
 *         "needsAnswer": boolean,       // a person wrote and expects a reply
 *         "needsPerson": boolean,       // price, discount, refund or money: a person writes the answer
 *         "answered": boolean,          // Sent holds a reply, or the server flagged \Answered
 *         "companyId": string | null,   // Twenty company, when one is known
 *         "receivedAt": ISO,
 *         "draft": "none" | "pending" | "created" | "answered" | "existing" | "rejected",
 *         "draftAt"?: ISO,              // when the draft was appended
 *         "by": "rules" | "model" | "pending"
 *       }
 *     }
 *   }
 *
 * draft: none = no answer wanted · pending = wanted, not made yet (limit, model
 * deferred) · created = in Drafts · answered = Sent already replied · existing =
 * Drafts already held one · rejected = the text broke a rule, a person writes it.
 */
import { spawnSync } from "node:child_process"
import { createHmac, randomUUID } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { senderAddress, type SentTarget } from "@/lib/funnel/reply"
import {
  buildDraftMime,
  buildPrompt,
  countBy,
  dedupeKey,
  doorDue,
  draftProblem,
  emptyIndex,
  FINAL_STATES,
  hintLabel,
  isAddress,
  isArabic,
  judge,
  normId,
  parseModelOut,
  repliedIds,
  sensitiveDraft,
  type DraftState,
  type IndexItem,
  type Label,
  type TriageIndex,
  type TriageMail,
  type Verdict,
} from "@/lib/funnel/triage"

import { twentyClient, type TwentyClient } from "../crm/twenty-rest"
import { isAuthFailure, openSession, type MailSession } from "./imap-read"
import { argv, flag, loadEnv } from "./lib"
import { keychainPassword, SALES_MAILBOX } from "./mailbox"
import { salesLineUrl } from "./send"
import { loadAllLedgers } from "./store"

const HI_MAILBOX = "hi@databayt.org"
const INDEX_FILE = join(process.cwd(), "scripts/crm/.data/mail-triage.json")
const KUN_CLAUDE = join(homedir(), ".claude/bin/kun-claude.sh")
/** Model calls per run, drafts or not: a ceiling so a flood cannot burn the plan. */
const MAX_MODEL_CALLS = 15
const MAX_CRM_LOOKUPS = 30

const APPLY = flag("apply")
const HOURS = Number(argv("hours", "72")) || 72
const LIMIT = Math.max(0, Number(argv("limit", "5")))
const ONLY = argv("mailbox", "").trim().toLowerCase()
const RESET = argv("reset-auth", "").trim().toLowerCase()

function readIndex(): TriageIndex {
  if (!existsSync(INDEX_FILE)) return emptyIndex()
  try {
    const j = JSON.parse(readFileSync(INDEX_FILE, "utf8")) as TriageIndex
    return j.version === 1 ? j : emptyIndex()
  } catch {
    return emptyIndex()
  }
}

/** Whole-file replace, so a crash never leaves half an index. */
function writeIndex(idx: TriageIndex): void {
  if (!APPLY) return
  idx.updatedAt = new Date().toISOString()
  // Keep the file bounded: items older than 30 days leave the index.
  const keep = Date.now() - 30 * 86_400_000
  for (const [k, v] of Object.entries(idx.items))
    if (new Date(v.receivedAt).getTime() < keep) delete idx.items[k]
  mkdirSync(dirname(INDEX_FILE), { recursive: true })
  const tmp = `${INDEX_FILE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(idx, null, 2))
  renameSync(tmp, INDEX_FILE)
}

type ModelResult = "deferred" | ReturnType<typeof parseModelOut>

/** One headless Claude run with no tools. Exit 75 = capped or parked: defer. */
function askModel(prompt: string): ModelResult {
  if (!existsSync(KUN_CLAUDE)) return "deferred"
  const res = spawnSync(
    KUN_CLAUDE,
    [
      "-p",
      prompt,
      "--model",
      "sonnet",
      "--effort",
      "low",
      "--max-turns",
      "2",
      "--tools",
      "",
    ],
    {
      encoding: "utf8",
      timeout: 4 * 60_000,
      cwd: tmpdir(),
      env: { ...process.env, KUN_JOB: "funnel:triage" },
    }
  )
  if (res.status === 75) return "deferred"
  if (res.status !== 0) return null
  return parseModelOut(res.stdout ?? "")
}

async function findCompany(
  t: TwentyClient,
  addr: string
): Promise<string | null> {
  const safe = addr.replace(/["%\\]/g, "")
  const pick = (res: unknown, plural: string, key: string): string | null => {
    const data = (res as { data?: Record<string, unknown> })?.data ?? {}
    const rows = (data[plural] as Record<string, unknown>[] | undefined) ?? []
    const v = rows[0]?.[key]
    return typeof v === "string" ? v : null
  }
  const q = (f: string) => encodeURIComponent(f)
  try {
    // A company's contact is a text field (an email or a phone), a person's is a composite.
    const c = pick(
      await t.rest(
        "GET",
        `companies?limit=1&depth=0&filter=${q(`principalContact[ilike]:"%${safe}%"`)}`
      ),
      "companies",
      "id"
    )
    if (c) return c
    return pick(
      await t.rest(
        "GET",
        `people?limit=1&depth=0&filter=${q(`emails.primaryEmail[eq]:"${safe}"`)}`
      ),
      "people",
      "companyId"
    )
  } catch {
    return null
  }
}

/** The sender as a keyed hash: the ledger can tell two people apart, nobody can read who. */
function leadKeyOf(from: string): string | undefined {
  const secret = (process.env.SALES_LINE_SECRET ?? "").trim()
  const addr = senderAddress(from).toLowerCase()
  return secret && isAddress(addr)
    ? createHmac("sha256", secret).update(addr).digest("hex").slice(0, 32)
    : undefined
}

/** Tell the door ledger who wrote and who was answered. Stops at the first refusal; the next run goes on. */
async function saveDoors(idx: TriageIndex): Promise<string> {
  const due = Object.values(idx.items).filter(doorDue)
  if (!APPLY || !due.length) return `doors: ${due.length} to record`
  let saved = 0
  for (const i of due) {
    const ok = await fetch(`${salesLineUrl()}/api/sales/doors`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-sales-key": (process.env.SALES_LINE_SECRET ?? "").trim(),
      },
      body: JSON.stringify({
        emailLead: {
          key: i.leadKey,
          door: i.mailbox === HI_MAILBOX ? "email-hi" : "email-sales",
          receivedAt: i.receivedAt,
          ...(i.companyId ? { companyId: i.companyId } : {}),
          answered: i.answered,
        },
      }),
      signal: AbortSignal.timeout(15_000),
    })
      // A site without the route answers 200 with a page: only {ok:true} counts.
      .then(async (r) => ((await r.json()) as { ok?: boolean }).ok === true)
      .catch(() => false)
    if (!ok) break
    i.doorSaved = i.answered ? "answered" : "open"
    saved++
  }
  return `doors: recorded ${saved} of ${due.length}`
}

interface Totals {
  read: number
  skippedFinal: number
  linked: number
  would: number
  modelCalls: number
  deferred: number
  drafts: Record<DraftState, number>
  needsAnswer: number
  answered: number
  needsPerson: number
}

async function runMailbox(
  mailbox: string,
  idx: TriageIndex,
  schools: SentTarget[],
  own: string[],
  crm: () => TwentyClient | null
): Promise<{ items: IndexItem[]; totals: Totals } | null> {
  const state = (idx.mailboxes[mailbox] ??= {})
  if (state.authFailed && RESET !== mailbox) {
    console.log(
      `${mailbox}: skipped — a login was refused earlier (${state.authFailedAt}); fix the password, then --reset-auth=${mailbox}`
    )
    return null
  }
  const pass = keychainPassword(mailbox)
  if (!pass) {
    console.log(`${mailbox}: not connected (no Keychain item)`)
    return null
  }
  let session: MailSession
  try {
    session = await openSession(mailbox, pass)
  } catch (e) {
    if (isAuthFailure(e)) {
      state.authFailed = true
      state.authFailedAt = new Date().toISOString()
      console.log(
        `${mailbox}: LOGIN REFUSED — stopped, not retried${APPLY ? ", recorded" : ""}`
      )
      writeIndex(idx)
    } else
      console.log(
        `${mailbox}: could not connect (${(e as { code?: string })?.code ?? "error"}) — stopped`
      )
    return null
  }
  if (RESET === mailbox) {
    delete state.authFailed
    delete state.authFailedAt
  }

  const totals: Totals = {
    read: 0,
    skippedFinal: 0,
    linked: 0,
    would: 0,
    modelCalls: 0,
    deferred: 0,
    drafts: {
      none: 0,
      pending: 0,
      created: 0,
      answered: 0,
      existing: 0,
      rejected: 0,
    },
    needsAnswer: 0,
    answered: 0,
    needsPerson: 0,
  }
  const items: IndexItem[] = []
  try {
    const since = new Date(Date.now() - HOURS * 3_600_000)
    const inbox = await session.readInbox(HOURS)
    const sent = repliedIds(await session.refs("Sent", since))
    const drafted = repliedIds(await session.refs("Drafts"))
    totals.read = inbox.length
    let draftsLeft = LIMIT
    let modelLeft = MAX_MODEL_CALLS
    let lookups = 0
    let modelDown = false

    for (const m of inbox) {
      const mail: TriageMail = { ...m }
      const key = dedupeKey(mailbox, mail)
      const prev = idx.items[key]
      const id = normId(m.messageId)
      const isAnswered = m.answeredFlag || (!!id && sent.has(id))
      const hasDraft = !!id && drafted.has(id)

      // Decided and done in an earlier run: never looked at twice.
      if (prev && prev.by !== "pending" && FINAL_STATES.includes(prev.draft)) {
        totals.skippedFinal++
        prev.answered = prev.answered || isAnswered
        items.push(prev)
        continue
      }

      const v: Verdict = judge(mail, { own, schools })
      const lang = isArabic(`${m.subject}\n${m.body}`) ? "ar" : "en"
      const replyTo = v.replyTo
      let label: Label | null =
        prev && prev.by !== "pending" ? prev.label : v.label
      let needsAnswer: boolean | null =
        prev && prev.by !== "pending" ? prev.needsAnswer : v.needsAnswer
      let needsPerson = v.needsPerson || !!prev?.needsPerson
      let by: IndexItem["by"] =
        prev?.by === "model" ? "model" : v.label ? "rules" : "pending"
      let draftText = ""

      // The model: to classify what the rules could not, and to write the text.
      // A password question is classified by the model and answered by the fixed text.
      const canDraft =
        !!replyTo && !isAnswered && !hasDraft && draftsLeft > 0 && !v.sensitive
      const wantDraft = canDraft && needsAnswer !== false
      if (label === null || wantDraft) {
        if (modelDown || modelLeft <= 0) totals.deferred++
        else {
          modelLeft--
          totals.modelCalls++
          const out = askModel(
            buildPrompt(mail, {
              fixed: label,
              wantDraft,
              person: needsPerson,
              lang,
              box: mailbox === HI_MAILBOX ? "hi" : "sales",
            })
          )
          if (out === "deferred") {
            modelDown = true
            totals.deferred++
          } else if (out === null) totals.deferred++
          else {
            if (label === null) {
              label = out.label
              by = "model"
            }
            if (needsAnswer === null) needsAnswer = out.needsAnswer
            needsPerson = needsPerson || out.needsPerson
            if (wantDraft && needsAnswer) draftText = out.draft
          }
        }
      }
      if (label === null) label = hintLabel(mail)
      if (by === "pending" && label !== null && v.label !== null) by = "rules"

      // What happens to the draft.
      let draft: DraftState = "none"
      if (by === "pending") draft = "pending"
      else if (needsAnswer) {
        if (isAnswered) draft = "answered"
        else if (hasDraft) draft = "existing"
        else if (!replyTo) {
          needsPerson = true // no safe address (a phone-only lead): a person reaches out
        } else if (v.sensitive) {
          draftText = sensitiveDraft(lang)
          draft = "pending"
        } else draft = "pending"
      }

      // CRM link: the ledger match, else a Twenty lookup (bounded).
      let companyId = v.companyId ?? prev?.companyId ?? null
      if (
        !companyId &&
        needsAnswer &&
        label !== "junk" &&
        lookups < MAX_CRM_LOOKUPS
      ) {
        const t = crm()
        const addr = senderAddress(m.from)
        if (t && isAddress(addr)) {
          lookups++
          companyId = await findCompany(t, addr)
        }
      }
      if (companyId) totals.linked++

      // Make the draft (a dry run only counts it).
      if (draft === "pending" && draftText && replyTo && draftsLeft > 0) {
        const problem = v.sensitive ? null : draftProblem(draftText, own)
        if (problem) {
          draft = "rejected"
          needsPerson = true
        } else {
          draftsLeft--
          if (!APPLY) totals.would++
          else {
            const raw = buildDraftMime({
              from: mailbox,
              to: replyTo,
              subject: m.subject,
              inReplyTo: m.messageId,
              references: m.references,
              body: draftText,
              now: new Date(),
              uid: randomUUID(),
            })
            try {
              if (await session.append(raw)) draft = "created"
            } catch {
              /* stays pending; the Drafts check next run guards against a double */
            }
          }
        }
      }

      const item: IndexItem = {
        mailbox,
        messageId: m.messageId,
        uid: m.uid,
        label,
        needsAnswer: !!needsAnswer,
        needsPerson,
        answered: isAnswered,
        companyId,
        receivedAt: m.date,
        draft,
        ...(draft === "created" ? { draftAt: new Date().toISOString() } : {}),
        by,
        ...(leadKeyOf(m.from) ? { leadKey: leadKeyOf(m.from) } : {}),
        ...(prev?.doorSaved ? { doorSaved: prev.doorSaved } : {}),
      }
      idx.items[key] = item
      items.push(item)
      // With --apply, persist after every made draft: a crash never forgets one.
      if (APPLY && draft === "created") writeIndex(idx)
    }
  } finally {
    await session.close()
  }
  state.lastRunAt = new Date().toISOString()
  for (const i of items) {
    totals.drafts[i.draft]++
    if (i.needsAnswer) totals.needsAnswer++
    if (i.answered) totals.answered++
    if (i.needsPerson) totals.needsPerson++
  }
  return { items, totals }
}

async function main() {
  loadEnv()
  const idx = readIndex()
  const boxes = [SALES_MAILBOX, HI_MAILBOX].filter((b) => !ONLY || b === ONLY)
  if (!boxes.length) {
    console.log(`unknown --mailbox (${SALES_MAILBOX} | ${HI_MAILBOX})`)
    process.exitCode = 1
    return
  }
  const schools: SentTarget[] = []
  for (const l of loadAllLedgers())
    for (const r of l.rows)
      if (r.lane === "email" && r.status === "sent")
        schools.push({ companyId: r.companyId, email: r.to, at: r.at })
  let client: TwentyClient | null | undefined
  const crm = () => {
    if (client === undefined) {
      try {
        client = twentyClient()
      } catch {
        client = null
      }
    }
    return client
  }

  console.log(
    `${APPLY ? "APPLY" : "DRY — nothing written"} · last ${HOURS}h · up to ${LIMIT} draft(s) per run`
  )
  for (const mb of boxes) {
    const r = await runMailbox(
      mb,
      idx,
      schools,
      [SALES_MAILBOX, HI_MAILBOX],
      crm
    )
    if (!r) continue
    const t = r.totals
    console.log(
      `${mb}: read ${t.read} · labels ${JSON.stringify(countBy(r.items))} · needs answer ${t.needsAnswer} · answered ${t.answered} · needs person ${t.needsPerson} · CRM linked ${t.linked}`
    )
    console.log(
      `  drafts: ${APPLY ? `created ${t.drafts.created}` : `would create ${t.would}`} · pending ${t.drafts.pending} · answered ${t.drafts.answered} · existing ${t.drafts.existing} · rejected ${t.drafts.rejected} · none ${t.drafts.none} · already done ${t.skippedFinal} · model calls ${t.modelCalls} · deferred ${t.deferred}`
    )
  }
  console.log(await saveDoors(idx))
  writeIndex(idx)
}

main().then(
  () => process.exit(process.exitCode ?? 0),
  (e) => {
    console.error(e instanceof Error ? e.message.slice(0, 200) : "failed")
    process.exit(1)
  }
)
