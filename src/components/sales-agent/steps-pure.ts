// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The sales agent's rules, pure so they are tested: what counts as STOP, what
 * a person must take over, how a burst of lines becomes one turn, what a
 * qualify answer looks like. No I/O here — answer.ts does the sending.
 */

export type Lang = "ar" | "en"
export type QuestionKey = "students" | "system" | "decider"
export type HandoffReason =
  | "discount"
  | "contract"
  | "payment"
  | "anger"
  | "human"
  | "unknown"
  | "capped"

export interface Qualify {
  studentCount?: number
  currentSystem?: string
  decisionMaker?: string
  trialRequested?: boolean
  filmSent?: boolean
  qualifyScore?: number
  handoffReason?: string
  /** The qualify question the last reply asked, so a bare answer can be read. */
  asked?: QuestionKey
}

// ── text ────────────────────────────────────────────────────────────────

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩"
const PERSIAN_INDIC = "۰۱۲۳۴۵۶۷۸۹"

/** ٣٠٠ → 300, ۳۰۰ → 300. */
export function asciiDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (c) => {
    const i = ARABIC_INDIC.indexOf(c)
    return String(i >= 0 ? i : PERSIAN_INDIC.indexOf(c))
  })
}

/** Lowercase, no diacritics/tatweel, one alef, ى→ي, punctuation to spaces. */
export function norm(s: string): string {
  return asciiDigits(s.normalize("NFKC").toLowerCase())
    .replace(/[ً-ْـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export const langOf = (text: string): Lang => (/[؀-ۿ]/.test(text) ? "ar" : "en")

// ── STOP ────────────────────────────────────────────────────────────────

const FILLER = new Set([
  "please",
  "pls",
  "plz",
  "thanks",
  "thank",
  "you",
  "ok",
  "okay",
  "kindly",
  "من",
  "فضلك",
  "رجاء",
  "لو",
  "سمحت",
  "شكرا",
  "ارجوك",
  "ياريت",
  "يا",
  "اخي",
  "استاذ",
])
const STOP_WORD = new Set([
  "stop",
  "unsubscribe",
  "cancel",
  "remove",
  "optout",
  "opt",
  "out",
  "ايقاف",
  "توقف",
  "توقفوا",
  "توقفو",
  "الغاء",
  "اوقف",
  "اوقفوا",
  "وقف",
  "ازاله",
])
const GLUE = new Set([
  "me",
  "it",
  "now",
  "messaging",
  "messages",
  "message",
  "texting",
  "us",
  "all",
  "the",
  "from",
  "list",
  "subscription",
  "الرسائل",
  "الاشتراك",
  "المراسله",
  "عني",
  "لي",
  "لنا",
  "الان",
  "فورا",
  "الارسال",
  "ارسال",
  "من",
  "القايمه",
  "القائمه",
])
const STOP_PHRASE: RegExp[] = [
  /\b(dont|do not|don't) (message|text|contact|write|send|call|bother)( to)? (me|us)/,
  /\bleave me alone\b/,
  /\bremove (me|us) from\b/,
  /\bstop (messaging|texting|contacting|sending|bothering)\b/,
  /لا (ترسل|تراسل|تتواصل|تكلم|تتصل)\w*/,
  /(كفايه|بطلو|بطل) (رسايل|رسائل|ارسال|مراسله)/,
]

/**
 * STOP is the whole message — the word, or only a way of saying it ("please
 * stop", «ايقاف», «الغاء الاشتراك», "stop messaging me", «لا ترسلوا لنا») — or a
 * clear don't-contact-me sentence. "Did the system stop?" is a question, not an
 * opt-out: every token of a short message must be a stop word, glue or filler.
 */
export function isStop(text: string | null | undefined): boolean {
  const t = norm(text ?? "")
  if (!t) return false
  if (STOP_PHRASE.some((re) => re.test(t))) return true
  const tokens = t.split(" ").filter((w) => !FILLER.has(w))
  if (tokens.length === 0 || tokens.length > 4) return false
  return (
    tokens.some((w) => STOP_WORD.has(w)) &&
    tokens.every((w) => STOP_WORD.has(w) || GLUE.has(w))
  )
}

export function stopConfirmText(lang: Lang): string {
  return lang === "ar"
    ? "تم، لن نراسلك بعد الآن. نعتذر عن الإزعاج، وأي وقت تحتاج بالقلم نحن في الخدمة."
    : "Done — we won't message you again. Sorry for the interruption, and we're here whenever you need Balqalam."
}

export function handoffHoldText(lang: Lang): string {
  return lang === "ar"
    ? "تمام، سأوصل طلبك لزميلي المختص وسيرد عليك بنفسه قريبًا."
    : "Got it — I'm passing this to my colleague, who will reply to you personally soon."
}

// ── hand-off triggers ───────────────────────────────────────────────────

const HANDOFF: [HandoffReason, RegExp][] = [
  [
    "anger",
    /\b(scam|fraud|spam|stupid|useless|terrible|disgusting|angry|complain\w*|report you|harass\w*|annoying|waste of|how did you get my (number|phone)|where did you get my (number|phone)|shame on you)\b|نصب|احتيال|مزعج|ازعاج|شكوي|اشتكي|اشتكيكم|زفت|حرام عليكم|من اين حصلتم|منين جبتو|وين جبتو|غاضب|زعلان|قرف|وقاحه|بلاغ عنكم/,
  ],
  [
    "contract",
    /\b(contract|legal|lawyer|agreement|terms and conditions|nda|vat|tax)\b|عقد|عقود|قانوني|قانون|محامي|اتفاقيه|شروط واحكام|ضريبه|ضريبة/,
  ],
  [
    "payment",
    /\b(iban|wire transfer|bank (account|details|transfer)|credit card|receipt|invoice|i('ve| have)? paid|already paid|where (do|can) i (pay|transfer))\b|تحويل بنكي|حساب بنكي|ايبان|فاتوره|ايصال|دفعت|بنكك|اين اسدد|وين ادفع|رقم الحساب/,
  ],
  [
    "discount",
    /\b(discount|cheaper|lower (the )?price|too expensive|negotiat\w*|better price|special price|any offer|waive)\b|خصم|تخفيض|اقل سعر|ارخص|غالي|تفاوض|سعر خاص|سعر افضل/,
  ],
  [
    "human",
    /\b((talk|speak|chat) (to|with) (a |an |the )?(human|person|someone|manager|sales|agent|real)|call me|phone call|real person|your manager)\b|اتكلم مع (شخص|انسان|مسوول|مسؤول|مدير|احد)|كلمني|اتصل(وا)? بي|اتصلو بي|اريد التحدث مع|مسؤول المبيعات|شخص حقيقي|رقم المسؤول/,
  ],
]

/** The reason a person must take this over, from what the school wrote — null when the agent may answer. */
export function handoffTrigger(
  text: string | null | undefined
): HandoffReason | null {
  const t = norm(text ?? "")
  if (!t) return null
  for (const [reason, re] of HANDOFF) if (re.test(t)) return reason
  return null
}

/** A sincere "are you a bot?" — the agent must not deny it (the prompt gets a reminder). */
export function asksIfBot(text: string): boolean {
  const t = norm(text)
  return (
    /\b(are you|r u) (a |an )?(bot|robot|ai|machine|human|real|person|chatgpt)\b|\bis this (a )?(bot|ai|robot)\b|\b(bot|robot) or (human|real|person)\b/.test(
      t
    ) ||
    /هل انت (بوت|روبوت|انسان|شخص|حقيقي|ذكاء)|انت (بوت|روبوت|انسان|شخص حقيقي)|بوت ولا|روبوت ولا|انسان ولا/.test(
      t
    )
  )
}

// ── burst grouping ──────────────────────────────────────────────────────

/** Lines are collected until the chat has been quiet this long, then ONE turn answers them. */
export const BURST_QUIET_MS = 20_000

export interface BurstLine {
  id: string
  text: string
  arrivedAt: Date
}

/** Milliseconds still to wait: quiet window minus the time since the newest line. 0 = go. */
export function burstQuietLeft(
  lines: BurstLine[],
  now: Date,
  quietMs = BURST_QUIET_MS
): number {
  if (lines.length === 0) return 0
  const newest = Math.max(...lines.map((l) => l.arrivedAt.getTime()))
  return Math.max(0, quietMs - (now.getTime() - newest))
}

/** One turn's input: lines in arrival order, a redelivered id counted once, empty lines dropped. */
export function groupBurst(lines: BurstLine[]): {
  ids: string[]
  text: string
} {
  const seen = new Set<string>()
  const ordered = [...lines].sort(
    (a, b) => a.arrivedAt.getTime() - b.arrivedAt.getTime()
  )
  const kept = ordered.filter((l) => {
    if (seen.has(l.id)) return false
    seen.add(l.id)
    return true
  })
  return {
    ids: kept.map((l) => l.id),
    text: kept
      .map((l) => l.text.trim())
      .filter(Boolean)
      .join("\n"),
  }
}

/** Only the run whose line is still the newest answers the burst. */
export const ownsBurst = (myId: string, newestId: string | null | undefined) =>
  !!newestId && myId === newestId

// ── who typed it ────────────────────────────────────────────────────────

/**
 * A fromMe message the line did not send (its id is not among our stored
 * outbound ids) was typed by a person on the phone: the agent steps out of
 * that chat. Our own echo arrives with an id we recorded.
 */
export const fromMeIsHuman = (knownOurs: boolean): boolean => !knownOurs

export type InboundDecision =
  | "stop"
  | "skip-opted"
  | "skip-human"
  | "skip-paused"
  | "handoff"
  | "answer"

/** What to do with a burst of inbound text, before any model is asked. STOP beats everything but an earlier STOP. */
export function decideInbound(input: {
  text: string
  mode: string
  optedOut: boolean
  paused: boolean
  /** The burst's separate lines: a STOP among them counts even when the joined text does not read as one. */
  lines?: string[]
}): { decision: InboundDecision; reason?: HandoffReason } {
  // Already opted out: never message again — not even to confirm a second STOP.
  if (input.optedOut) return { decision: "skip-opted" }
  if (isStop(input.text) || input.lines?.some(isStop))
    return { decision: "stop" }
  if (input.mode === "human") return { decision: "skip-human" }
  if (input.paused) return { decision: "skip-paused" }
  const reason = handoffTrigger(input.text)
  if (reason) return { decision: "handoff", reason }
  return { decision: "answer" }
}

// ── qualify ─────────────────────────────────────────────────────────────

export const QUESTION_ORDER: QuestionKey[] = ["students", "system", "decider"]

export function nextQuestion(q: Qualify): QuestionKey | null {
  if (q.studentCount == null) return "students"
  if (!q.currentSystem) return "system"
  if (!q.decisionMaker) return "decider"
  return null
}

export const qualifyComplete = (q: Qualify) => nextQuestion(q) === null

const OWNER =
  /\b(self|owner|director|principal|head ?master|manager|founder)\b|مالك|مدير|صاحب|مؤسس|رئيس/

/** 0–100 from the answers: size, how weak the current system is, who decides, and a trial request. */
export function qualifyScore(q: Qualify): number {
  let s = 0
  const n = q.studentCount ?? 0
  s += n >= 250 ? 40 : n >= 100 ? 30 : n >= 30 ? 20 : n > 0 ? 10 : 0
  if (q.currentSystem) {
    s += /^(none|paper|excel)$/i.test(q.currentSystem.trim()) ? 25 : 15
  }
  if (q.decisionMaker) s += OWNER.test(norm(q.decisionMaker)) ? 25 : 10
  if (q.trialRequested) s += 10
  return Math.min(100, s)
}

/** Merge answers into a qualify record; score and the asked-marker follow. Undefined values never erase. */
export function mergeQualify(prev: Qualify, update: Partial<Qualify>): Qualify {
  const next: Qualify = { ...prev }
  for (const [k, v] of Object.entries(update))
    if (v !== undefined) (next as Record<string, unknown>)[k] = v
  next.qualifyScore = qualifyScore(next)
  return next
}

const cleanValue = (s: string, max = 80) =>
  s
    .replace(/[\u0000-\u001f\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)

/** A student count from words: "300", "٣٠٠ طالب", "about 1,200 students". Null when none. */
export function parseStudentCount(text: string, bare = false): number | null {
  const t = asciiDigits(text).replace(/(\d)[,٬](?=\d{3}\b)/g, "$1")
  const near = t.match(
    /(\d{1,6})\s*(?:\+)?\s*(?:طالب|طلاب|طالبه|طالبة|تلميذ|student|pupil|kid|child)/i
  )
  const any = bare ? t.match(/\b(\d{1,6})\b/) : null
  const n = Number((near ?? any)?.[1])
  return Number.isFinite(n) && n >= 1 && n <= 200_000 ? n : null
}

/**
 * The deterministic reading of a reply to the question we asked — what the
 * agent falls back to when the model returns no state line. A bare number
 * answers "how many students"; free text answers the other two.
 */
export function extractAnswer(
  asked: QuestionKey | undefined,
  text: string
): Partial<Qualify> {
  const out: Partial<Qualify> = {}
  const students = parseStudentCount(text, asked === "students")
  if (students != null && (asked === "students" || asked === undefined))
    out.studentCount = students
  if (asked === "system") {
    const t = norm(text)
    if (
      /\b(no|none|nothing|nope)\b|ما عندنا|لا يوجد|ما في|لايوجد|ماعندنا/.test(t)
    )
      out.currentSystem = "none"
    else if (/ورق|دفاتر|يدوي|paper|manual|notebook/.test(t))
      out.currentSystem = "paper"
    else if (/excel|اكسل|sheet/.test(t)) out.currentSystem = "excel"
    else if (t) out.currentSystem = cleanValue(text)
  }
  if (asked === "decider") {
    const t = norm(text)
    if (/\b(i|me|myself|my decision)\b|(^|\s)انا($|\s)|عندي القرار/.test(t))
      out.decisionMaker = "self"
    else if (t) out.decisionMaker = cleanValue(text)
  }
  return out
}

// ── the model's state line ──────────────────────────────────────────────

export interface ParsedReply {
  text: string
  update: Partial<Qualify>
  handoff: HandoffReason | null
}

const STATE_TAG = /\[\[\s*state\s*:([^\]]*)\]\]/gi
const HANDOFF_REASONS = new Set([
  "discount",
  "contract",
  "payment",
  "anger",
  "human",
  "unknown",
])

/**
 * Claude ends each reply with a line it writes for us and the school never sees:
 * `[[state: students=300; system=Excel; decider=owner; trial=yes; ask=system; handoff=discount]]`.
 * Everything in it is untrusted text: values are cleaned and capped, unknown keys
 * ignored. The tag is stripped from the text wherever it appears.
 */
export function parseReply(raw: string): ParsedReply {
  const update: Partial<Qualify> = {}
  let handoff: HandoffReason | null = null
  for (const m of raw.matchAll(STATE_TAG)) {
    for (const pair of (m[1] ?? "").split(";")) {
      const i = pair.indexOf("=")
      if (i < 0) continue
      const k = pair.slice(0, i).trim().toLowerCase()
      const v = cleanValue(pair.slice(i + 1))
      if (!v || (k !== "handoff" && /^(null|unknown|-|n\/a)$/i.test(v)))
        continue
      if (/^none$/i.test(v) && k !== "system") continue
      if (k === "students") {
        const n = parseStudentCount(v, true)
        if (n != null) update.studentCount = n
      } else if (k === "system")
        update.currentSystem = v.toLowerCase() === "none" ? "none" : v
      else if (k === "decider") update.decisionMaker = v
      else if (k === "trial") update.trialRequested = /^(yes|true|1)$/i.test(v)
      else if (k === "ask" && QUESTION_ORDER.includes(v as QuestionKey))
        update.asked = v as QuestionKey
      else if (k === "handoff" && HANDOFF_REASONS.has(v.toLowerCase()))
        handoff = v.toLowerCase() as HandoffReason
    }
  }
  const text = raw
    .replace(STATE_TAG, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  return { text, update, handoff }
}

/** Split a reply into at most 3 short WhatsApp lines (the prompt asks for 1–3). */
export function replyLines(text: string, max = 3): string[] {
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length <= max) return lines
  return [...lines.slice(0, max - 1), lines.slice(max - 1).join(" ")]
}
