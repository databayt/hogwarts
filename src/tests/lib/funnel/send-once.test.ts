// @vitest-environment node
import { describe, expect, it, vi } from "vitest"

import { kunApi } from "../../../../scripts/funnel/kun-api"
import { sendOnce } from "../../../../scripts/funnel/send-once"
import { fakeKun } from "./fake-kun"

const KEY = { companyId: "c-1", lane: "email" as const, touch: 1, wave: "m1", variant: "em-ar@1" }
const env = { SALES_SHARED: "1" }
const sleep = async () => {}

describe("sendOnce", () => {
  it("calls send once when two senders start together", async () => {
    const kun = fakeKun()
    const api = kun.api("mac")
    await api.takeLease()
    const send = vi.fn(async () => "id")
    const out = await Promise.all([
      sendOnce(KEY, send, { env, api, sleep }),
      sendOnce(KEY, send, { env, api, sleep }),
    ])
    expect(send).toHaveBeenCalledTimes(1)
    expect(out.map((o) => o.sent).sort()).toEqual([false, true])
  })

  it("calls send once across two computers", async () => {
    const kun = fakeKun()
    const send = vi.fn(async () => "id")
    const run = async (machine: string) => {
      const api = kun.api(machine)
      await api.takeLease()
      return sendOnce(KEY, send, { env, api, sleep })
    }
    await Promise.all([run("mac"), run("windows")])
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("does not send after a sender died between claim and settle", async () => {
    const kun = fakeKun()
    const api = kun.api("mac")
    await api.takeLease()
    await api.claim(KEY)
    const send = vi.fn(async () => "id")
    expect(await sendOnce(KEY, send, { env, api, sleep })).toEqual({ sent: false, why: "claimed" })
    expect(send).not.toHaveBeenCalled()
  })

  it("does not send when kun is unreachable", async () => {
    const kun = fakeKun()
    kun.state.down = true
    const send = vi.fn(async () => "id")
    const out = await sendOnce(KEY, send, { env, api: kun.api("mac"), sleep })
    expect(out.sent).toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it("does not send on a 200 of the wrong shape, or without a token", async () => {
    const send = vi.fn(async () => "id")
    const odd = kunApi({
      env: {},
      token: () => "t",
      fetch: (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch,
    })
    expect(await sendOnce(KEY, send, { env, api: odd, sleep })).toEqual({ sent: false, why: "unexpected answer" })
    const none = vi.fn()
    const bare = kunApi({ env: {}, token: () => "", fetch: none as unknown as typeof fetch })
    expect((await sendOnce(KEY, send, { env, api: bare, sleep })).sent).toBe(false)
    expect(none).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it("settles failed and rethrows when send throws", async () => {
    const kun = fakeKun()
    const api = kun.api("mac")
    await api.takeLease()
    await expect(
      sendOnce(KEY, async () => Promise.reject(new Error("refused")), { env, api, sleep })
    ).rejects.toThrow("refused")
    expect([...kun.sends.values()][0].status).toBe("failed")
  })

  it("keeps the success, with a warning, when settle fails", async () => {
    const kun = fakeKun()
    const api = kun.api("mac")
    await api.takeLease()
    const settle = vi.fn(api.settle)
    const out = await sendOnce(
      KEY,
      async () => {
        kun.state.down = true
        return "id"
      },
      { env, api: { ...api, settle }, sleep }
    )
    expect(out).toMatchObject({ sent: true, value: "id" })
    expect(out.sent && out.warning).toContain("stays open")
    expect(settle).toHaveBeenCalledTimes(4)
    expect([...kun.sends.values()][0].status).toBe("claimed")
  })

  it("makes no network call when SALES_SHARED is unset", async () => {
    const kun = fakeKun()
    const global = vi.spyOn(globalThis, "fetch")
    const send = vi.fn(async () => "id")
    expect(await sendOnce(KEY, send, { env: {}, api: kun.api("mac") })).toEqual({ sent: true, value: "id" })
    expect(await sendOnce(KEY, send, { env: {} })).toEqual({ sent: true, value: "id" })
    expect(kun.fetcher).not.toHaveBeenCalled()
    expect(global).not.toHaveBeenCalled()
    global.mockRestore()
  })
})
