// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import "server-only"

/**
 * A tiny client for the ONE support MCP (kun.databayt.org/api/mcp): Streamable
 * HTTP, stateless, POST only, JSON-RPC 2.0. It only ever calls `tools/call`.
 *
 * Never throws. Any failure (no token, network, timeout, HTTP error, a
 * JSON-RPC error, an isError result, an empty answer) resolves to null, so a
 * broken lookup costs the bot a lookup, never the reply.
 *
 * Env: KUN_MCP_SUPPORT_TOKEN (Bearer; unset disables the client),
 *      KUN_MCP_URL (default https://kun.databayt.org/api/mcp).
 */

const DEFAULT_URL = "https://kun.databayt.org/api/mcp"
export const KUN_MCP_TIMEOUT_MS = 4000

/** The token, trimmed (env values can carry a trailing newline); "" when unset. */
function token(): string {
  return process.env.KUN_MCP_SUPPORT_TOKEN?.trim() ?? ""
}

export function kunMcpEnabled(): boolean {
  return token() !== ""
}

let seq = 0

export async function callKunTool(
  name: string,
  args: Record<string, unknown>,
  options: { signal?: AbortSignal } = {}
): Promise<string | null> {
  const bearer = token()
  if (!bearer) return null
  try {
    const timeout = AbortSignal.timeout(KUN_MCP_TIMEOUT_MS)
    const res = await fetch(process.env.KUN_MCP_URL?.trim() || DEFAULT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++seq,
        method: "tools/call",
        params: { name, arguments: args },
      }),
      signal: options.signal
        ? AbortSignal.any([options.signal, timeout])
        : timeout,
      cache: "no-store",
    })
    if (!res.ok) return null
    const body = (await res.json()) as {
      error?: unknown
      result?: {
        isError?: boolean
        content?: { type?: string; text?: string }[]
      }
    }
    if (body.error || !body.result || body.result.isError) return null
    const text = (body.result.content ?? [])
      .filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text as string)
      .join("\n")
      .trim()
    return text || null
  } catch {
    return null
  }
}
