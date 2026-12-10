// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * A card for a person: a hand-off, a hidden number, a failed reply. Posts to the
 * funnel channel (the same one scripts/funnel/notify.ts reaches through Hermes —
 * the app has no Hermes, so it uses the Slack bot token, as mkan does).
 * SLACK_BOT_TOKEN + SALES_SLACK_CHANNEL. Never throws.
 */
const FUNNEL_CHANNEL = "C0BRXUREB8W"

export async function postSalesCard(text: string): Promise<boolean> {
  const token = process.env.SLACK_BOT_TOKEN?.trim()
  if (!token) {
    console.warn(`[sales-line] no SLACK_BOT_TOKEN — card not posted:\n${text}`)
    return false
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1_500))
    const res = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        channel: process.env.SALES_SLACK_CHANNEL?.trim() || FUNNEL_CHANNEL,
        text,
        unfurl_links: false,
      }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => null)
    const json = (await res?.json().catch(() => ({}))) as
      | { ok?: boolean }
      | undefined
    if (json?.ok) return true
  }
  console.error("[sales-line] slack card lost after a retry")
  return false
}
