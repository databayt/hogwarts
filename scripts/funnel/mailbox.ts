/**
 * The sales@ mailbox — one place for its address, its Keychain item and the
 * "not connected" line, so send.ts (SMTP), inbox.ts (IMAP) and tick.ts agree.
 *
 * Namecheap Private Email: IMAP mail.privateemail.com:993 (TLS), SMTP
 * mail.privateemail.com:465 (TLS). The password lives ONLY in the macOS
 * Keychain (service privateemail-imap, account = the mailbox) — the same
 * service name Machine's mail feature uses for hi@. It is read at the moment
 * of use and never printed, logged or put in an env file.
 */
import { spawnSync } from "node:child_process"

export const SALES_MAILBOX = "sales@databayt.org"
export const MAIL_HOST = "mail.privateemail.com"
export const KEYCHAIN_SERVICE = "privateemail-imap"

export const NOT_CONNECTED = `sales@ is not connected: add the Keychain item ${KEYCHAIN_SERVICE} / ${SALES_MAILBOX}`

/** The mailbox replies are read from: FUNNEL_MAILBOX, else sales@. */
export const defaultMailbox = (env: NodeJS.ProcessEnv = process.env): string =>
  (env.FUNNEL_MAILBOX ?? "").trim() || SALES_MAILBOX

/** True when the mailbox is the Private Email one this module can reach. */
export const isSalesMailbox = (mailbox: string): boolean =>
  mailbox.trim().toLowerCase() === SALES_MAILBOX

/** Keychain password for the mailbox, or "" when the item is absent. */
export function keychainPassword(account: string = SALES_MAILBOX): string {
  // Windows has no Keychain: the Kun app hands the password over for the run.
  if (account === SALES_MAILBOX && process.env.SALES_SMTP_PASSWORD)
    return process.env.SALES_SMTP_PASSWORD
  if (process.platform !== "darwin") return ""
  const res = spawnSync(
    "security",
    ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", account, "-w"],
    { encoding: "utf8", timeout: 15_000 }
  )
  if (res.status !== 0) return ""
  return (res.stdout ?? "").replace(/\r?\n$/, "")
}
