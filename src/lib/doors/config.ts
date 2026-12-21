// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The one WhatsApp number every /wa/<door> link opens (hogwarts#660). Plain
 * module (no "use client", no server-only) so the thmanyah copy and the route
 * both read the same fallback: the number the site already shows.
 */
export const SITE_WHATSAPP = "249919071294"

/**
 * International digits only. `WHATSAPP_DOOR_NUMBER` overrides the site number;
 * anything that is not 8-15 digits is ignored, so a bad setting can never
 * point the redirect somewhere odd.
 */
export function doorNumber(raw: string | undefined | null): string {
  const digits = (raw ?? "").replace(/[^\d]/g, "")
  return digits.length >= 8 && digits.length <= 15 ? digits : SITE_WHATSAPP
}
