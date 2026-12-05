/**
 * Read-only IMAP read of the sales@ inbox for inbox.ts. Never moves, flags,
 * deletes or marks anything: the mailbox is opened read-only (EXAMINE) and
 * bodies are fetched with BODY.PEEK (imapflow's `source`), so \Seen is never
 * set either — a person reading sales@ sees exactly what they would have.
 */
import { ImapFlow } from "imapflow"
import { simpleParser, type ParsedMail } from "mailparser"

import { MAIL_HOST, SALES_MAILBOX } from "./mailbox"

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

