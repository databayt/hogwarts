/**
 * Read-only IMAP read of the sales@ inbox for inbox.ts. Never moves, flags,
 * deletes or marks anything: the mailbox is opened read-only (EXAMINE) and
 * bodies are fetched with BODY.PEEK (imapflow's `source`), so \Seen is never
 * set either — a person reading sales@ sees exactly what they would have.
 */
import { ImapFlow } from "imapflow"
import { simpleParser, type ParsedMail } from "mailparser"

import { parseRefHeaders } from "@/lib/funnel/triage"

import { MAIL_HOST, SALES_MAILBOX } from "./mailbox"
import { sentFolder } from "./sent-copy"

/** The shape inbox.ts feeds classifySchoolReply / matchSender. */
export interface Mail {
  from: string
  subject: string
  date: string
  body: string
}

/** A parsed MIME message → the classify input. Pure; the tested seam. */
export function parsedToMail(p: ParsedMail, fallbackDate?: Date): Mail {
  const first = p.from?.value?.[0]
  const from = first?.address
    ? first.name
      ? `${first.name} <${first.address}>`
      : first.address
    : (p.from?.text ?? "")
  const when = p.date ?? fallbackDate ?? new Date()
  return {
    from: from.trim(),
    subject: (p.subject ?? "").trim(),
    date: when.toISOString(),
    body: p.text ?? "",
  }
}

export async function readImap(
  hours: number,
  password: string,
  mailbox: string = SALES_MAILBOX
): Promise<Mail[]> {
  const client = new ImapFlow({
    host: MAIL_HOST,
    port: 993,
    secure: true,
    auth: { user: mailbox, pass: password },
    logger: false,
  })
  const out: Mail[] = []
  await client.connect()
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true })
    try {
      const cutoff = new Date(Date.now() - hours * 3_600_000)
      const uids = await client.search({ since: cutoff }, { uid: true })
      if (!uids || !uids.length) return out
      for await (const msg of client.fetch(
        uids,
        { source: true, internalDate: true },
        { uid: true }
      )) {
        if (!msg.source) continue
        const received =
          msg.internalDate instanceof Date
            ? msg.internalDate
            : msg.internalDate
              ? new Date(msg.internalDate)
              : undefined
        if (received && received < cutoff) continue
        out.push(parsedToMail(await simpleParser(msg.source), received))
      }
    } finally {
      lock.release()
    }
  } finally {
    await client.logout().catch(() => client.close())
  }
  return out
}


// ---------------------------------------------------------------------------
// Mail triage session (scripts/funnel/triage.ts): ONE login, then read INBOX,
// Sent and Drafts, and — only when the caller asks — append a draft. The read
// side is the same read-only contract as above; the one write is append().

export const draftsFolder = (boxes: { path: string; specialUse?: string }[]): string | null =>
  boxes.find((b) => b.specialUse === "\\Drafts")?.path ??
  boxes.find((b) => /^(inbox[./])?drafts?$/i.test(b.path))?.path ??
  null

/** True when the server refused the login: never retry, the account would lock. */
export const isAuthFailure = (e: unknown): boolean => {
  const x = e as { authenticationFailed?: boolean; serverResponseCode?: string } | null
  return !!x && (x.authenticationFailed === true || x.serverResponseCode === "AUTHENTICATIONFAILED")
}

export interface FullMail {
  uid: number
  messageId: string
  from: string
  replyTo?: string
  subject: string
  date: string
  body: string
  inReplyTo?: string
  references: string[]
  listUnsubscribe: boolean
  autoSubmitted?: string
  precedence?: string
  answeredFlag: boolean
}

export interface MailSession {
  readInbox(hours: number): Promise<FullMail[]>
  /** In-Reply-To / References of every message in a folder since `since` (headers only). */
  refs(folder: "Sent" | "Drafts", since?: Date): Promise<{ inReplyTo?: string; references: string[] }[]>
  append(raw: string): Promise<boolean>
  close(): Promise<void>
}

const ids = (v: string | string[] | undefined): string[] =>
  (Array.isArray(v) ? v.join(" ") : (v ?? "")).match(/<[^<>\s]+>/g) ?? []

/** A parsed message → FullMail. Pure; the tested seam. */
export function parsedToFull(p: ParsedMail, uid: number, answered: boolean, fallback?: Date): FullMail {
  const base = parsedToMail(p, fallback)
  const h = (n: string) => {
    const v = p.headers.get(n)
    return typeof v === "string" ? v : undefined
  }
  return {
    uid,
    messageId: p.messageId ?? "",
    from: base.from,
    replyTo: p.replyTo?.value?.[0]?.address,
    subject: base.subject,
    date: base.date,
    body: base.body,
    inReplyTo: p.inReplyTo,
    references: ids(p.references),
    listUnsubscribe: p.headers.has("list-unsubscribe"),
    autoSubmitted: h("auto-submitted"),
    precedence: h("precedence"),
    answeredFlag: answered,
  }
}

/** Connect once. Throws on a refused login (see isAuthFailure). */
export async function openSession(mailbox: string, password: string): Promise<MailSession> {
  const client = new ImapFlow({
    host: MAIL_HOST,
    port: 993,
    secure: true,
    auth: { user: mailbox, pass: password },
    logger: false,
  })
  client.on("error", () => {})
  await client.connect()
  const folders = await client.list()
  const pathOf = (which: "Sent" | "Drafts") =>
    which === "Sent" ? sentFolder(folders) : draftsFolder(folders)
  return {
    async readInbox(hours) {
      const out: FullMail[] = []
      const lock = await client.getMailboxLock("INBOX", { readOnly: true })
      try {
        const cutoff = new Date(Date.now() - hours * 3_600_000)
        const uids = await client.search({ since: cutoff }, { uid: true })
        if (!uids || !uids.length) return out
        for await (const msg of client.fetch(
          uids,
          { source: { start: 0, maxLength: 400_000 }, internalDate: true, flags: true },
          { uid: true }
        )) {
          if (!msg.source) continue
          const received = msg.internalDate ? new Date(msg.internalDate) : undefined
          if (received && received < cutoff) continue
          out.push(
            parsedToFull(await simpleParser(msg.source), msg.uid, !!msg.flags?.has("\\Answered"), received)
          )
        }
      } finally {
        lock.release()
      }
      return out
    },
    async refs(which, since) {
      const path = pathOf(which)
      if (!path) return []
      const rows: { inReplyTo?: string; references: string[] }[] = []
      const lock = await client.getMailboxLock(path, { readOnly: true })
      try {
        const uids = await client.search(since ? { since } : { all: true }, { uid: true })
        if (!uids || !uids.length) return rows
        for await (const msg of client.fetch(
          uids,
          { headers: ["in-reply-to", "references"] },
          { uid: true }
        )) {
          const raw = msg.headers ? msg.headers.toString("utf8") : ""
          rows.push(parseRefHeaders(raw))
        }
      } finally {
        lock.release()
      }
      return rows
    },
    async append(raw) {
      const path = draftsFolder(folders)
      if (!path) return false
      const res = await client.append(path, Buffer.from(raw, "utf8"), ["\\Draft", "\\Seen"])
      return !!res
    },
    async close() {
      await client.logout().catch(() => client.close())
    },
  }
}
