// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { doorNumber } from "@/lib/doors/config"
import {
  doorOrUnknown,
  FIRST_TOUCH_COOKIE,
  FIRST_TOUCH_DAYS,
  firstTouchFromParams,
  greeting,
  isBotOrPrefetch,
  normalizeDoor,
  parseFirstTouch,
  serializeFirstTouch,
  shortCode,
  waLink,
  type DoorLang,
} from "@/lib/doors/pure"
import { writeDoor } from "@/lib/doors/store"
import { cookieDomainForHost } from "@/lib/root-domain"
import { detectLocale } from "@/components/internationalization/locale-detect"

export const dynamic = "force-dynamic"

/** A slow or broken ledger must never hold the redirect. */
const WRITE_BUDGET_MS = 1500

function pageLang(req: Request, url: URL): DoorLang {
  const asked = url.searchParams.get("lang")
  if (asked === "ar" || asked === "en") return asked
  const cookie = /(?:^|;\s*)NEXT_LOCALE=([^;]+)/.exec(
    req.headers.get("cookie") ?? ""
  )?.[1]
  const locale = detectLocale({
    cookieLocale: cookie,
    acceptLanguage: req.headers.get("accept-language"),
  })
  return locale === "en" ? "en" : "ar"
}

async function within<T>(p: Promise<T>, ms: number): Promise<void> {
  await Promise.race([
    p.then(() => undefined),
    new Promise<void>((r) => setTimeout(r, ms)),
  ]).catch(() => undefined)
}

/**
 * balqalam.com/wa/<door>: count the click, then open WhatsApp with a greeting
 * that carries a short code. The destination is always `https://wa.me/<digits>`
 * (the number comes from WHATSAPP_DOOR_NUMBER or the site's own number): the
 * door and the language are never part of the target, so there is no open
 * redirect. An unknown or malformed door still redirects, counted as "unknown".
 * Public: the proxy lets /wa/* through with no locale prefix and no login.
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ door: string }> }
) {
  const url = new URL(req.url)
  let raw = ""
  try {
    raw = decodeURIComponent((await ctx.params).door)
  } catch {
    raw = ""
  }
  const door = doorOrUnknown(raw)
  const lang = pageLang(req, url)
  const code = shortCode()
  const target = waLink(
    doorNumber(process.env.WHATSAPP_DOOR_NUMBER),
    greeting(lang, code)
  )

  const headers = new Headers({
    Location: target,
    "Cache-Control": "no-store",
  })

  const touch = firstTouchFromParams(url.searchParams)
  if (!isBotOrPrefetch(req.headers)) {
    await within(
      writeDoor({
        door,
        kind: "click",
        channel: "whatsapp",
        code,
        source: touch?.source,
        medium: touch?.medium,
        campaign: touch?.campaign,
        page: url.searchParams.get("from")?.slice(0, 120) || undefined,
      }),
      WRITE_BUDGET_MS
    )

    // First touch: a person who came through a named door and later fills a
    // form is attributed to it. Never overwrites an earlier touch.
    const cookieHeader = req.headers.get("cookie") ?? ""
    const existing = new RegExp(
      `(?:^|;\\s*)${FIRST_TOUCH_COOKIE}=([^;]+)`
    ).exec(cookieHeader)?.[1]
    if (!parseFirstTouch(existing) && normalizeDoor(raw)) {
      const domain = cookieDomainForHost(req.headers.get("host") ?? "")
      headers.append(
        "Set-Cookie",
        [
          `${FIRST_TOUCH_COOKIE}=${serializeFirstTouch({ ...touch, door })}`,
          "Path=/",
          `Max-Age=${FIRST_TOUCH_DAYS * 86400}`,
          "SameSite=Lax",
          "HttpOnly",
          ...(process.env.NODE_ENV === "production" ? ["Secure"] : []),
          ...(domain ? [`Domain=${domain}`] : []),
        ].join("; ")
      )
    }
  }
  return new Response(null, { status: 302, headers })
}
