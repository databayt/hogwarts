/**
 * One school, one touch, one send, whichever computer runs.
 *
 * kun's claim is an insert: the computer whose insert lands sends, everyone
 * else does not. A claim left open (a crash between claim and settle) is never
 * retried by a machine. Off unless SALES_SHARED=1; then it only calls send().
 */
import { kunApi, type KunApi, type SendKey } from "./kun-api"

export type SendOnce<T> =
  | { sent: true; value: T; warning?: string }
  | { sent: false; why: string }

export interface SendOnceDeps {
  env?: Record<string, string | undefined>
  api?: KunApi
  sleep?: (ms: number) => Promise<void>
}

const SETTLE_WAITS = [1_000, 3_000, 9_000]

export async function sendOnce<T>(
  key: SendKey,
  send: () => Promise<T>,
  deps: SendOnceDeps = {}
): Promise<SendOnce<T>> {
  // Read at call time: the scripts load .env after their imports.
  if ((deps.env ?? process.env).SALES_SHARED !== "1") return { sent: true, value: await send() }

  const api = deps.api ?? kunApi({ env: deps.env })
  const claim = await api.claim(key)
  if (!claim.ok) return { sent: false, why: claim.error }

  let value: T
  try {
    value = await send()
  } catch (e) {
    // No note: a mail error text often carries the address.
    await api.settle(claim.data.id, "failed")
    throw e
  }

  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  let last = await api.settle(claim.data.id, "sent")
  for (const ms of SETTLE_WAITS) {
    if (last.ok || last.error === "not_claimed") break
    await sleep(ms)
    last = await api.settle(claim.data.id, "sent")
  }
  // It left. An open claim only stops a second send, which is the safe side.
  return last.ok
    ? { sent: true, value }
    : { sent: true, value, warning: `sent, but kun did not record it (${last.error}): claim ${claim.data.id} stays open` }
}
