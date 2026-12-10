// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import { tool, type ToolSet } from "ai"
import { z } from "zod"

import { recordSupportItem } from "@/lib/support/inbox"
import { scrub } from "@/lib/support/scrub"

import { liveKbEnabled, loadLiveEntries, toTopics } from "./knowledge"
import { callKunTool, kunMcpEnabled } from "./kun-mcp"
import codeIndex from "./support-code-index.json"
import supportRoutes from "./support-routes.json"
import { matchTopics, normalize, terms } from "./support"

/**
 * The bot's tools: how it looks things up instead of answering from static
 * text alone. Four of them, each small and read-only except `open_case`:
 *
 *  - search_kb    guides + LIVE support entries (only with SUPPORT_LIVE_KB=1,
 *                 scoped to the asking school exactly as knowledge.ts scopes)
 *  - find_route   "where do I find X" → a page name and path
 *  - search_code  the build-time product map (routes and menu labels only —
 *                 never source text, env names or file contents)
 *  - open_case    hand the case to the support inbox
 *  - ask_kun      (only with KUN_MCP_SUPPORT_TOKEN) the company support MCP's
 *                 knowledge base + code map, for what search_kb did not find
 *
 * Every tool swallows its own failure and returns an empty result: a broken
 * tool must cost the answer a lookup, never the reply.
 */

/** The model may take this many steps (a tool call and its answer = 2). */
export const TOOL_STEP_CAP = 3

/**
 * Groq models that do function calling. gpt-oss-20b/120b both do
 * (console.groq.com/docs/model/openai/gpt-oss-20b: "Tool Use"). Anything
 * else — and CHATBOT_TOOLS=0 — answers without tools, as before.
 */
const TOOL_MODELS = /^(openai\/gpt-oss-|llama-3\.3-|meta-llama\/llama-4-|qwen\/qwen3-)/

export function toolsEnabledFor(model: string): boolean {
  return process.env.CHATBOT_TOOLS !== "0" && TOOL_MODELS.test(model)
}

export interface ToolContext {
  /** The asking school's id; null on the main domain (global entries only). */
  schoolId: string | null
  senderRole: string | null
  /** The signed-in user's id; null for an anonymous visitor. */
  userId?: string | null
  lang: "ar" | "en"
  /** Idempotency key for open_case within the support inbox. */
  sourceRef: string
  /** The user's latest message, filed with a case. */
  lastUserText: string
}

/** Three or four lines for the system prompt when tools are on. */
export function toolPrompt(): string {
  const lines = [
    "## Tools",
    "- search_kb: look up the guide or a solved case before saying you don't know. find_route / search_code: answer \"where do I find X\" with the page's name.",
    "- open_case: call it when you cannot answer, or the user reports a bug or a problem, then tell them the team will follow up.",
    "- Answer in the user's language. Never invent a feature, page, button or price: if the tools return nothing, say so.",
  ]
  if (kunMcpEnabled())
    lines.splice(
      3,
      0,
      "- ask_kun: only when search_kb found nothing, for a how-to or \"where is X\" in the wider support knowledge."
    )
  return lines.join("\n")
}

const ANSWER_CHARS = 600
const MAX_RESULTS = 5

const trim = (s: string, n: number) =>
  s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`

interface IndexEntry {
  kind: "page" | "label" | "action"
  route: string
  label_ar: string
  label_en: string
}
const INDEX = codeIndex as IndexEntry[]

/** Entries ranked by how many of the query's terms their labels or route hold. */
function rank<T>(
  query: string,
  rows: T[],
  text: (row: T) => string
): T[] {
  const q = new Set(terms(query))
  if (!q.size) return []
  return rows
    .map((row, i) => {
      const hay = normalize(text(row))
      let hits = 0
      for (const t of q) if (hay.includes(t)) hits++
      return { row, hits, i }
    })
    .filter((s) => s.hits > 0)
    .sort((a, b) => b.hits - a.hits || a.i - b.i)
    .map((s) => s.row)
}

export async function searchKb(ctx: ToolContext, query: string) {
  const live = liveKbEnabled() ? await loadLiveEntries(ctx.schoolId) : []
  const topics = matchTopics([query], MAX_RESULTS, undefined, {
    // The sales guides belong to the main domain; a school member's desk
    // never answers from them.
    excludeSales: ctx.schoolId !== null,
    extra: toTopics(live),
  })
  return topics.map((t) => ({
    slug: t.slug,
    title: t.title[ctx.lang],
    answer: trim(t.answer[ctx.lang], ANSWER_CHARS),
    source: t.slug.startsWith("entry:") ? ("live" as const) : ("guide" as const),
  }))
}

export function findRoute(ctx: ToolContext, what: string) {
  void ctx
  const fromGuides = rank(
    what,
    supportRoutes.filter((r) => r.routes?.length),
    (r) => `${r.title.ar} ${r.title.en} ${r.slug.replace(/-/g, " ")}`
  ).map((r) => ({
    label_ar: r.title.ar,
    label_en: r.title.en,
    path: r.routes[0],
  }))
  const fromIndex = rank(
    what,
    INDEX.filter((e) => e.kind !== "page" || !e.route.includes(":")),
    (e) => `${e.label_ar} ${e.label_en}`
  ).map((e) => ({ label_ar: e.label_ar, label_en: e.label_en, path: e.route }))
  const seen = new Set<string>()
  return [...fromGuides, ...fromIndex]
    .filter((r) => !seen.has(r.path) && seen.add(r.path))
    .slice(0, MAX_RESULTS)
}

export function searchCode(ctx: ToolContext, query: string) {
  void ctx
  return rank(
    query,
    INDEX,
    (e) => `${e.label_ar} ${e.label_en} ${e.route.replace(/[/:-]/g, " ")}`
  )
    .slice(0, MAX_RESULTS)
    .map((e) => ({
      kind: e.kind,
      route: e.route,
      label_ar: e.label_ar,
      label_en: e.label_en,
    }))
}

export async function openCase(ctx: ToolContext, summary: string) {
  const id = await recordSupportItem({
    door: "CHATBOT",
    sourceRef: ctx.sourceRef,
    text: `${summary.trim()}\n\nUser: ${ctx.lastUserText}`,
    schoolId: ctx.schoolId,
    senderRole: ctx.senderRole,
    userId: ctx.userId ?? null,
    lang: ctx.lang,
  })
  return { ok: id !== null }
}

/** Run a tool body; on any failure the model gets an empty, honest result. */
async function safely<T>(name: string, empty: T, run: () => Promise<T> | T) {
  try {
    return await run()
  } catch (error) {
    console.error(`[chatbot] tool ${name} failed`, error)
    return empty
  }
}

const ASK_KUN_CHARS = 1500

/**
 * search_kb then search_code on the company support MCP, as one compact text.
 * The question leaves the building, so it goes only if the scrub finds no
 * phone, email, code, PIN in it; otherwise (or with nothing found) the result
 * is empty.
 */
export async function askKun(
  ctx: ToolContext,
  query: string,
  signal?: AbortSignal
): Promise<{ found: boolean; text: string }> {
  void ctx
  const q = query.trim()
  if (!kunMcpEnabled() || !scrub(q).ok) return { found: false, text: "" }
  const opts = { signal }
  const [kb, code] = await Promise.all([
    callKunTool("search_kb", { query: q }, opts),
    callKunTool("search_code", { query: q }, opts),
  ])
  const parts = [
    kb && `Knowledge:\n${kb}`,
    code && `Code map:\n${code}`,
  ].filter((p): p is string => Boolean(p))
  return parts.length
    ? { found: true, text: trim(parts.join("\n\n"), ASK_KUN_CHARS) }
    : { found: false, text: "" }
}

export function buildTools(ctx: ToolContext): ToolSet {
  const tools: ToolSet = {
    search_kb: tool({
      description:
        "Search the support guides and solved cases for how to do something in Balqalam. Returns up to 5 {slug, title, answer, source}.",
      inputSchema: z.object({
        query: z.string().min(2).max(300).describe("The question, in the user's words"),
      }),
      execute: ({ query }) => safely("search_kb", [], () => searchKb(ctx, query)),
    }),
    find_route: tool({
      description:
        "Find which page does something (\"where do I add a student?\"). Returns up to 5 {label_ar, label_en, path}.",
      inputSchema: z.object({
        what: z.string().min(2).max(200).describe("What the user wants to do or open"),
      }),
      execute: ({ what }) => safely("find_route", [], () => findRoute(ctx, what)),
    }),
    search_code: tool({
      description:
        "Search the product's pages, menu labels and actions by name. Returns up to 5 {kind, route, label_ar, label_en}. Names and routes only.",
      inputSchema: z.object({
        query: z.string().min(2).max(200).describe("A page, menu or button name"),
      }),
      execute: ({ query }) => safely("search_code", [], () => searchCode(ctx, query)),
    }),
    open_case: tool({
      description:
        "Hand this conversation to the support team. Use when you cannot answer, or the user reports a bug or problem.",
      inputSchema: z.object({
        summary: z.string().min(3).max(500).describe("One or two sentences: what the user needs"),
      }),
      execute: ({ summary }) =>
        safely("open_case", { ok: false }, () => openCase(ctx, summary)),
    }),
  }
  // Extra, and only with the company MCP's token: the other four stay as they are.
  if (kunMcpEnabled())
    tools.ask_kun = tool({
      description:
        "Search databayt's support knowledge and code map for a how-to or \"where is X\" when search_kb found nothing. Arabic or English. Returns {found, text}.",
      inputSchema: z.object({
        query: z.string().min(2).max(300).describe("The question, in the user's words"),
      }),
      execute: ({ query }, { abortSignal }) =>
        safely("ask_kun", { found: false, text: "" }, () =>
          askKun(ctx, query, abortSignal)
        ),
    })
  return tools
}
