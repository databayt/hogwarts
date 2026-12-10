// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/** Digits only, no "00" dial prefix: what Evolution wants and what we compare on. */
export const digitsOf = (s: string): string =>
  s.replace(/[^\d]/g, "").replace(/^00/, "")

/** E.164 with a leading "+"; null when it cannot be a phone number. */
export function toE164(s: string | null | undefined): string | null {
  const d = digitsOf(s ?? "")
  return d.length >= 8 && d.length <= 15 ? `+${d}` : null
}

/** A whole number becomes "+•••••••678": the Machine app never sees more than the last 3 digits. */
export function maskPhone(phone: string): string {
  const d = digitsOf(phone)
  return `+${"•".repeat(Math.max(0, d.length - 3))}${d.slice(-3)}`
}

export const isDirectJid = (jid: string | undefined | null): boolean =>
  !!jid && (jid.endsWith("@s.whatsapp.net") || jid.endsWith("@lid"))

export interface JidKey {
  remoteJid?: string
  remoteJidAlt?: string
  senderPn?: string
  participantAlt?: string
  participantPn?: string
}

/**
 * One person, two addresses: the phone (`<digits>@s.whatsapp.net`) and the
 * hidden `<id>@lid`. A message may carry either or both (Evolution v2 puts the
 * other one in remoteJidAlt / senderPn).
 */
export function resolveAddresses(key: JidKey): {
  phone: string | null
  lid: string | null
} {
  const all = [
    key.remoteJid,
    key.remoteJidAlt,
    key.senderPn,
    key.participantPn,
    key.participantAlt,
  ].filter((j): j is string => !!j)
  const lid = all.find((j) => j.endsWith("@lid"))?.split("@")[0] ?? null
  const pn = all.find((j) => j.endsWith("@s.whatsapp.net"))
  return { phone: pn ? toE164(pn.split("@")[0]) : null, lid }
}
