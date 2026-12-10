// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import Anthropic from "@anthropic-ai/sdk"

import {
  CLAUDE_MODEL,
  claudeClient,
  claudeEnabled,
} from "@/components/chatbot/claude/client"
import { costUsd } from "@/components/chatbot/claude/pricing"
import { capUntilNextMonth, reserve, settle } from "@/components/chatbot/spend"

/**
 * One sales turn on the chatbot's approved Claude lane: its key
 * (CHATBOT_ANTHROPIC_API_KEY, never ANTHROPIC_API_KEY), its Haiku model, and its
 * $18/month + $2/day cap, read from AIUsageLog. Spend is recorded under the
 * chatbot's lane name (jobId "sales-line") so it counts against the same cap.
 * A capped, disabled or failed call is a FALLBACK, never an error: the caller
 * sends nothing automatic and hands the chat to a person.
 */
export type TurnResult =
  | { ok: true; text: string; costUsd: number }
  | { ok: false; reason: "disabled" | "capped" | "error" | "refusal" }

const ESTIMATE_USD = 0.01
const TIMEOUT_MS = 25_000

export async function claudeTurn(opts: {
  system: [string, string]
  messages: Array<{ role: "user" | "assistant"; content: string }>
  userKey: string
}): Promise<TurnResult> {
  const client = claudeClient()
  if (!claudeEnabled() || !client) return { ok: false, reason: "disabled" }
  if (!(await reserve(ESTIMATE_USD))) return { ok: false, reason: "capped" }

  // The API wants the conversation to open with the user and alternate.
  const messages: typeof opts.messages = []
  for (const m of opts.messages) {
    const last = messages[messages.length - 1]
    if (last && last.role === m.role) last.content += `\n${m.content}`
    else messages.push({ ...m })
  }
  while (messages[0] && messages[0].role !== "user") messages.shift()
  if (messages.length === 0) {
    await settle(ESTIMATE_USD, null)
    return { ok: false, reason: "error" }
  }

  let spent: Parameters<typeof settle>[1] = null
  try {
    const params = {
      model: CLAUDE_MODEL,
      max_tokens: 500,
      system: [
        {
          type: "text",
          text: opts.system[0],
          cache_control: { type: "ephemeral" },
        },
        { type: "text", text: opts.system[1] },
      ],
      messages,
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
      metadata: { user_id: opts.userKey },
    }
    const res = await client.messages.create(
      params as unknown as Anthropic.MessageCreateParamsNonStreaming,
      { signal: AbortSignal.timeout(TIMEOUT_MS) }
    )
    const u = res.usage
    const usage = {
      input: u.input_tokens,
      read: u.cache_read_input_tokens ?? 0,
      write: u.cache_creation_input_tokens ?? 0,
      write1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0,
      output: u.output_tokens,
    }
    const cost = costUsd(usage)
    spent = {
      costUsd: cost,
      model: CLAUDE_MODEL,
      inputTokens: usage.input + usage.read + usage.write,
      outputTokens: usage.output,
      jobType: "chatbot",
      jobId: "sales-line",
    }
    if (res.stop_reason === "refusal") return { ok: false, reason: "refusal" }
    const text = res.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("")
      .trim()
    return text
      ? { ok: true, text, costUsd: cost }
      : { ok: false, reason: "error" }
  } catch (error) {
    if (
      error instanceof Anthropic.APIError &&
      (error.status === 402 ||
        /credit balance|billing|spend limit|usage limit/i.test(error.message))
    ) {
      capUntilNextMonth()
      return { ok: false, reason: "capped" }
    }
    console.error("[sales-line] claude turn failed", (error as Error).message)
    return { ok: false, reason: "error" }
  } finally {
    await settle(ESTIMATE_USD, spent)
  }
}
