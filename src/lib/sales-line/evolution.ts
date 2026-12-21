// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

import {
  EvolutionAPIError,
  getInstanceStatus,
} from "@/lib/whatsapp/evolution-client"

export const DEFAULT_INSTANCE = "balqalam-sales"

/**
 * The sales line and the unofficial bridge (hogwarts#643). The sales number was
 * restricted twice: WhatsApp forbids unofficial linked clients, and a lifted ban
 * can be put back. So the line may only READ the bridge's state, to show that
 * nothing is linked. It cannot pair and it cannot send. Sending returns with
 * Meta's official API, as a new transport and never through here.
 */
export class LineClosedError extends Error {
  constructor() {
    super("the sales line has no official WhatsApp connection")
  }
}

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

/** Always refuses, until the official connection replaces it. */
export async function sendLineText(
  _instance: string,
  _to: string,
  _text: string
): Promise<{ id: string }> {
  throw new LineClosedError()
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
