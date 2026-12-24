/** Does Gmail know these mailboxes? RCPT TO and QUIT: nothing is ever sent. Private to email-queue.ts fill. */
import { createConnection } from "node:net"
import { createInterface } from "node:readline"

/** Address → true (exists), false (refused). Throws unless a made-up control address is refused: then the answers mean nothing. */
export async function probeGmail(addresses: string[]): Promise<Map<string, boolean>> {
  const socket = createConnection({ host: "gmail-smtp-in.l.google.com", port: 25 })
  socket.setTimeout(20_000, () => socket.destroy(new Error("Gmail did not answer")))
  const lines = createInterface({ input: socket })[Symbol.asyncIterator]()
  const failed = new Promise<never>((_, no) => socket.once("error", no))
  failed.catch(() => {})
  const answer = async (): Promise<number> => {
    for (;;) {
      const l = await Promise.race([lines.next(), failed])
      if (l.done) throw new Error("Gmail closed the connection")
      if (/^\d{3} /.test(l.value)) return Number(l.value.slice(0, 3))
    }
  }
  const say = (s: string) => {
    socket.write(`${s}\r\n`)
    return answer()
  }
  try {
    await answer()
    await say("EHLO databayt.org")
    if ((await say("MAIL FROM:<>")) !== 250) throw new Error("Gmail refused the check")
    const control = `zq.no.such.box.${Date.now()}@gmail.com`
    if ((await say(`RCPT TO:<${control}>`)) !== 550) throw new Error("Gmail accepts any address today: the check means nothing")
    const out = new Map<string, boolean>()
    for (const a of addresses) {
      if (!/^[a-z0-9._+-]+@gmail\.com$/.test(a)) continue
      const code = await say(`RCPT TO:<${a}>`)
      if (code === 250 || code === 550) out.set(a, code === 250)
    }
    return out
  } finally {
    socket.end("QUIT\r\n")
  }
}
