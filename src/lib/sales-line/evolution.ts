// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import {
  createInstance,
  EvolutionAPIError,
  formatPhoneForWhatsApp,
  getInstanceStatus,
  sendText,
} from "@/lib/whatsapp/evolution-client"

/**
 * The sales line's door to Evolution (the bridge inside this app's container).
 * Sends and instance management go through the existing evolution-client; the
 * two calls it lacks (webhook set with our own events, connect with a pairing
 * number) are small fetches on the same env.
 */
export const DEFAULT_INSTANCE = "balqalam-sales"
export const WEBHOOK_EVENTS = ["MESSAGES_UPSERT", "MESSAGES_UPDATE"]

export type LineState = "open" | "close" | "connecting" | "missing" | "unknown"

/** The bridge itself is the problem (down, unreachable, key gone), not this one message. */
export function isLineDown(err: unknown): boolean {
  if (err instanceof EvolutionAPIError)
    return (
      err.status === 0 || err.status >= 500 || [401, 403].includes(err.status)
    )
  return true
}

/** A message-level refusal (a number that is not on WhatsApp): a 4xx other than auth/limits. */
export function isBadNumber(err: unknown): boolean {
  return (
    err instanceof EvolutionAPIError &&
    err.status >= 400 &&
    err.status < 500 &&
    ![401, 403, 404, 408, 429].includes(err.status)
  )
}

export async function sendLineText(
  instance: string,
  to: string,
  text: string
): Promise<{ id: string }> {
  const res = await sendText(instance, formatPhoneForWhatsApp(to), text)
  const id = res?.key?.id
  if (!id) throw new EvolutionAPIError(502, "Evolution sent no message id")
  return { id }
}

export async function lineState(instance: string): Promise<LineState> {
  try {
    const res = (await getInstanceStatus(instance)) as unknown as {
      instance?: { state?: string }
      state?: string
    }
    const s = res.instance?.state ?? res.state
    return s === "open" || s === "close" || s === "connecting" ? s : "unknown"
  } catch (err) {
    if (err instanceof EvolutionAPIError && err.status === 404) return "missing"
    throw err
  }
}

async function evo<T>(path: string, init?: RequestInit): Promise<T> {
  const base = (process.env.EVOLUTION_API_URL ?? "").replace(/\/+$/, "")
  if (!base) throw new EvolutionAPIError(500, "EVOLUTION_API_URL is not set")
  const res = await fetch(`${base}${path}`, {
    ...init,
    signal: AbortSignal.timeout(15_000),
    headers: {
      "Content-Type": "application/json",
      apikey: process.env.EVOLUTION_API_KEY ?? "",
    },
  })
  if (!res.ok)
    throw new EvolutionAPIError(
      res.status,
      `Evolution ${res.status} ${path}: ${(await res.text().catch(() => "")).slice(0, 200)}`
    )
  return (await res.json()) as T
}

export function setLineWebhook(instance: string, url: string) {
  return evo(`/webhook/set/${encodeURIComponent(instance)}`, {
    method: "POST",
    body: JSON.stringify({
      webhook: {
        enabled: true,
        url,
        byEvents: false,
        base64: false,
        events: WEBHOOK_EVENTS,
      },
    }),
  })
}

export interface PairResult {
  state: LineState
  qrBase64: string | null
  pairingCode: string | null
}

/**
 * Create the instance when it does not exist, point its webhook at us, and
 * return the QR (or an 8-character pairing code when `number` is given).
 * Idempotent: an instance that is already open is left alone.
 */
export async function pairLine(
  instance: string,
  url: string,
  number?: string
): Promise<PairResult> {
  let state = await lineState(instance)
  let qr: string | null = null
  let code: string | null = null
  if (state === "missing") {
    const created = (await createInstance(instance, url)) as unknown as {
      qrcode?: { base64?: string; pairingCode?: string }
    }
    qr = created.qrcode?.base64 ?? null
    code = created.qrcode?.pairingCode ?? null
    state = "connecting"
  }
  if (state === "open") return { state, qrBase64: null, pairingCode: null }
  // Our own events only: createInstance's list is wider than the line needs.
  await setLineWebhook(instance, url)
  if (!qr || number) {
    const q = number
      ? `?number=${encodeURIComponent(formatPhoneForWhatsApp(number))}`
      : ""
    const res = await evo<{ base64?: string; pairingCode?: string }>(
      `/instance/connect/${encodeURIComponent(instance)}${q}`
    )
    qr = res.base64 ?? qr
    code = res.pairingCode ?? code
  }
  return { state, qrBase64: qr, pairingCode: code }
}
