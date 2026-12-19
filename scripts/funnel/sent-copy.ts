/**
 * Files a copy of an email that left in the mailbox's Sent folder. Private
 * Email's SMTP keeps none (measured 2026-12-19), so without this a person who
 * opens sales@ sees the replies and not what was sent.
 *
 * Best effort and bounded: the email has already gone. A throw here would mark
 * the school failed, and a hang would get the run killed before the ledger is
 * written, so the school would be written to twice.
 */
import { ImapFlow } from "imapflow"

import { MAIL_HOST, SALES_MAILBOX } from "./mailbox"

export const SENT_COPY_MS = 25_000

/** The folder the server flags as Sent, else the one named so. */
export const sentFolder = (boxes: { path: string; specialUse?: string }[]): string | null =>
  boxes.find((b) => b.specialUse === "\\Sent")?.path ??
  boxes.find((b) => /^(inbox[./])?sent( items| messages| mail)?$/i.test(b.path))?.path ??
  null

/** `work`, or a throw after `ms`: never longer, whatever the server does. */
export async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<never>((_, no) => {
    timer = setTimeout(() => no(new Error(`no answer in ${ms / 1000} s`)), ms)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** True when the copy is in Sent. Never throws. */
export async function fileSentCopy(raw: Buffer, pass: string): Promise<boolean> {
  const client = new ImapFlow({
    host: MAIL_HOST,
    port: 993,
    secure: true,
    auth: { user: SALES_MAILBOX, pass },
    logger: false,
  })
  // imapflow also reports a dropped socket as an event; unheard, it would end the process.
  client.on("error", () => {})
  try {
    await within(
      SENT_COPY_MS,
      (async () => {
        await client.connect()
        const folder = sentFolder(await client.list())
        if (!folder) throw new Error("no Sent folder")
        if (!(await client.append(folder, raw, ["\\Seen"]))) throw new Error("the server kept no copy")
      })()
    )
    return true
  } catch (e) {
    console.log(`    ! sent, but no copy in Sent: ${e instanceof Error ? e.message : e}`)
    return false
  } finally {
    client.close()
  }
}
