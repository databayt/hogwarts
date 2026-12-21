// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import { randomUUID } from "node:crypto"
import type { SalesChat } from "@prisma/client"

import { db } from "@/lib/db"
import {
  agentMayAnswer,
  replyBlocked,
  ReplyRefusedError,
  sendReply,
} from "@/lib/sales-line/cloud"
import { postSalesCard } from "@/lib/sales-line/notify"
import {
  claimInbound,
  getLine,
  recentMessages,
  recordOut,
  releaseInbound,
  settleInbound,
} from "@/lib/sales-line/store"
import {
  markOptedOut,
  markReplied,
  mirrorQualify,
} from "@/lib/sales-line/twenty"

import { claudeTurn } from "./claude"
import { filmUrl, stablePrompt, volatilePrompt } from "./prompt"
import {
  asksIfBot,
  decideInbound,
  extractAnswer,
  groupBurst,
  handoffHoldText,
  isStop,
  langOf,
  mergeQualify,
  parseReply,
  qualifyComplete,
  replyLines,
  stopConfirmText,
  type HandoffReason,
  type Qualify,
} from "./steps-pure"

export type AnswerOutcome =
  | "answered"
  | "stopped"
  | "handoff"
  | "skipped"
  | "released"
  | "error"

export interface AnswerDeps {
  sleep?: (ms: number) => Promise<void>
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const COMPANY_LINK = "https://hogwarts.databayt.org/object/company/"

const qualifyOf = (chat: SalesChat): Qualify =>
  (chat.qualify && typeof chat.qualify === "object"
    ? chat.qualify
    : {}) as Qualify

/** Type-like pause before the reply: a person does not answer in the same second. */
const gapMs = (text: string) => Math.min(3500, 700 + text.length * 25)

/**
 * One reply is ONE message: each message counts against the free monthly replies.
 * "refused" means the line may not write here at all, so trying again is useless.
 */
async function send(
  chat: SalesChat,
  lines: string[],
  sleep: (ms: number) => Promise<void>,
  opts: { stopConfirm?: boolean } = {}
): Promise<"sent" | "failed" | "refused"> {
  const text = lines.join("\n\n")
  await sleep(gapMs(text))
  let id: string
  try {
    id = (await sendReply(chat, text, opts)).id
  } catch (err) {
    console.error("[sales-line] reply send failed", (err as Error).message)
    return err instanceof ReplyRefusedError ? "refused" : "failed"
  }
  // It went out: a failure to store it must not make the sweep answer twice.
  await recordOut({
    chatId: chat.id,
    evolutionId: id,
    text,
    by: "agent",
  }).catch((err) =>
    console.error("[sales-line] record", (err as Error).message)
  )
  return "sent"
}

async function handOff(
  chat: SalesChat,
  reason: HandoffReason,
  quote: string,
  qualify: Qualify
) {
  await db.salesChat.update({
    where: { id: chat.id },
    data: {
      mode: "human",
      stage: "handoff",
      qualify: { ...qualify, handoffReason: reason } as object,
    },
  })
  const link = chat.companyId
    ? `\n${COMPANY_LINK}${chat.companyId}`
    : "\n(inbound lead — not on a wave list)"
  await postSalesCard(
    `🙋 *Sales line hand-off* — ${reason}${chat.wave ? ` (wave ${chat.wave})` : ""}\n📱 ${chat.phone}\n> ${quote.replace(/\s+/g, " ").slice(0, 400)}\n` +
      `qualify: students=${qualify.studentCount ?? "?"} · system=${qualify.currentSystem ?? "?"} · decider=${qualify.decisionMaker ?? "?"} · score=${qualify.qualifyScore ?? "?"}${qualify.trialRequested ? " · TRIAL REQUESTED" : ""}\n` +
      `The agent is silent in this chat now. Answer within 24 hours of their last message, after that WhatsApp refuses it. Give the chat back from the Machine app (Sales › chats).${link}`
  )
}

/**
 * Answer every unanswered inbound line of one chat as ONE turn.
 *
 * Claim first (a line is answered once, even with the webhook and the sweep both
 * running), then the rules that need no model — STOP, an opted-out or human-owned
 * chat, a paused line, a hand-off trigger — and only then Claude. Capped or
 * failed Claude sends nothing automatic: it hands the chat to a person.
 */
export async function answerChat(
  chatId: string,
  deps: AnswerDeps = {}
): Promise<AnswerOutcome> {
  const sleep = deps.sleep ?? realSleep
  const chat = await db.salesChat.findUnique({ where: { id: chatId } })
  if (!chat) return "skipped"
  const token = randomUUID()
  const claimed = await claimInbound(chatId, token)
  if (claimed.length === 0) return "skipped"
  const ids = claimed.map((c) => c.id)
  const { text } = groupBurst(
    claimed.map((c) => ({ id: c.id, text: c.text, arrivedAt: c.createdAt }))
  )
  const line = await getLine()

  try {
    const verdict = decideInbound({
      text,
      lines: claimed.map((c) => c.text),
      mode: chat.mode,
      optedOut: chat.optedOut,
      paused: line.paused,
    })

    if (verdict.decision === "skip-paused") {
      await releaseInbound(token) // the sweep answers it after a resume
      return "released"
    }

    // The first reply moves the school to WARM — even when a person owns the chat,
    // and never for a STOP or an opted-out chat.
    let current = chat
    if (chat.stage === "new" && !chat.optedOut && verdict.decision !== "stop") {
      current = await db.salesChat.update({
        where: { id: chat.id },
        data: { stage: "warm" },
      })
      if (chat.companyId) await markReplied(chat.companyId).catch(() => {})
    }

    if (
      verdict.decision === "skip-opted" ||
      verdict.decision === "skip-human"
    ) {
      await settleInbound(ids)
      return "skipped"
    }

    if (verdict.decision === "stop") {
      const lang = langOf(claimed.find((c) => isStop(c.text))?.text ?? text)
      await db.salesChat.update({
        where: { id: chat.id },
        data: { optedOut: true, stage: "stopped" },
      })
      if (chat.companyId) await markOptedOut(chat.companyId).catch(() => {})
      await send(chat, [stopConfirmText(lang)], sleep, { stopConfirm: true })
      await settleInbound(ids)
      await postSalesCard(
        `🛑 *Sales line opt-out*${chat.wave ? ` (wave ${chat.wave})` : ""} — ${chat.phone}. Marked OPTED_OUT, one confirmation sent, never messaged again.${chat.companyId ? `\n${COMPANY_LINK}${chat.companyId}` : ""}`
      )
      return "stopped"
    }

    const qualify = qualifyOf(current)

    // The AI is not switched on, or this chat may not be written to: a person
    // gets the message, and nothing automatic goes out.
    if (!agentMayAnswer() || (await replyBlocked(chat.id))) {
      await handOff(current, "unknown", text, qualify)
      await settleInbound(ids)
      return "handoff"
    }

    if (verdict.decision === "handoff") {
      await send(current, [handoffHoldText(langOf(text))], sleep)
      await handOff(current, verdict.reason!, text, qualify)
      await settleInbound(ids)
      return "handoff"
    }

    // ── Claude ────────────────────────────────────────────────────────
    const history = await recentMessages(chat.id)
    const opening =
      history.find((m) => m.direction === "out" && m.by === "line")?.text ??
      null
    const firstReply = !history.some(
      (m) => m.direction === "in" && !ids.includes(m.id)
    )
    const turn = await claudeTurn({
      system: [
        stablePrompt(),
        volatilePrompt({
          qualify,
          firstReply,
          asksIfBot: asksIfBot(text),
          lang: langOf(text),
          opening,
        }),
      ],
      messages: history.map((m) => ({
        role: m.direction === "in" ? ("user" as const) : ("assistant" as const),
        content: m.text,
      })),
      userKey: `sales:${chat.id}`,
    })

    if (!turn.ok) {
      // Capped, disabled, refused or down: nothing automatic goes out.
      await handOff(
        current,
        turn.reason === "capped" ? "capped" : "unknown",
        text,
        qualify
      )
      await settleInbound(ids)
      return "handoff"
    }

    const parsed = parseReply(turn.text)
    const handing = parsed.handoff
    const lang = langOf(text)
    let lines = replyLines(parsed.text)
    if (lines.length === 0) lines = [handoffHoldText(lang)]

    // The film goes out once; if the model forgot, the first reply carries it.
    const film = filmUrl()
    const mentionsFilm = lines.some((l) => l.includes(film))
    if (!qualify.filmSent && !mentionsFilm && !handing)
      lines.push(
        lang === "ar"
          ? `فيلم قصير (دقيقتان) عن بالقلم: ${film}`
          : `A short two-minute film about Balqalam: ${film}`
      )

    const delivered = await send(current, lines, sleep)
    if (delivered === "refused") {
      await handOff(current, "unknown", text, qualify)
      await settleInbound(ids)
      return "handoff"
    }
    if (delivered === "failed") {
      await releaseInbound(token) // the connection is down: the sweep tries again
      return "error"
    }

    // The model's state line wins; the rules read a bare answer to the question we asked.
    const update: Partial<Qualify> = {
      ...extractAnswer(qualify.asked, text),
      ...parsed.update,
    }
    if (lines.some((l) => l.includes(film))) update.filmSent = true
    if (qualify.trialRequested) update.trialRequested = true
    const next = mergeQualify(qualify, update)
    const complete = qualifyComplete(next)

    await db.salesChat.update({
      where: { id: chat.id },
      data: {
        qualify: next as object,
        stage: handing ? "handoff" : complete ? "discovery" : "warm",
      },
    })
    if (chat.companyId && JSON.stringify(next) !== JSON.stringify(qualify))
      await mirrorQualify(
        chat.companyId,
        {
          studentCount: next.studentCount,
          currentSystem: next.currentSystem,
          decisionMaker: next.decisionMaker,
          qualifyScore: next.qualifyScore,
        },
        complete
      ).catch(() => {})

    if (handing)
      await handOff({ ...current, stage: "handoff" }, handing, text, next)
    else if (next.trialRequested && !qualify.trialRequested)
      await postSalesCard(
        `✅ *Trial requested* on the sales line${chat.wave ? ` (wave ${chat.wave})` : ""} — ${chat.phone}. Set up their trial school.${chat.companyId ? `\n${COMPANY_LINK}${chat.companyId}` : ""}`
      )
    await settleInbound(ids)
    return handing ? "handoff" : "answered"
  } catch (err) {
    console.error("[sales-line] answer failed", (err as Error).message)
    await releaseInbound(token).catch(() => {})
    return "error"
  }
}

/**
 * The safety net under the webhook's in-memory wait: a container restart loses a
 * sleeping burst, so this finds chats whose inbound lines have sat unanswered past
 * the quiet window (and are not older than 12 hours) and answers them. The claim
 * keeps it from racing a live run.
 */
export async function sweepChats(
  now = new Date(),
  deps: AnswerDeps = {},
  max = 20
): Promise<{ chats: number; outcomes: Record<string, number> }> {
  const rows = await db.salesMessage.groupBy({
    by: ["chatId"],
    where: {
      direction: "in",
      settledAt: null,
      createdAt: {
        lt: new Date(now.getTime() - 20_000),
        gt: new Date(now.getTime() - 12 * 3_600_000),
      },
    },
    orderBy: { chatId: "asc" },
    take: max,
  })
  const outcomes: Record<string, number> = {}
  for (const r of rows) {
    const o = await answerChat(r.chatId, deps)
    outcomes[o] = (outcomes[o] ?? 0) + 1
  }
  return { chats: rows.length, outcomes }
}
