// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { afterEach, describe, expect, it } from "vitest"

import { hookToken, hookTokenOk, salesKeyOk } from "@/lib/sales-line/auth"
import {
  mapStatus,
  messagesOf,
  messageText,
  statusUpdatesOf,
} from "@/lib/sales-line/events"
import { maskPhone, resolveAddresses, toE164 } from "@/lib/sales-line/phone"
import { inSendWindow, startOfZonedDay } from "@/lib/sales-line/time"

describe("phone", () => {
  it("normalises to E.164 and masks to the last 3 digits", () => {
    expect(toE164("00249 90-000-0001")).toBe("+249900000001")
    expect(toE164("123")).toBeNull()
    expect(maskPhone("+249900000001")).toBe("+•••••••••001")
    expect(maskPhone("+249900000001")).not.toContain("0000")
  })

  it("reads the phone and the lid out of one key", () => {
    expect(
      resolveAddresses({
        remoteJid: "9988@lid",
        remoteJidAlt: "249900000001@s.whatsapp.net",
      })
    ).toEqual({
      phone: "+249900000001",
      lid: "9988",
    })
    expect(resolveAddresses({ remoteJid: "9988@lid" })).toEqual({
      phone: null,
      lid: "9988",
    })
  })
})

describe("time (Africa/Khartoum, UTC+2)", () => {
  const line = { quietStart: "09:00", quietEnd: "20:00", tz: "Africa/Khartoum" }

  it("sends only inside the window", () => {
    expect(inSendWindow(new Date("2026-12-10T07:00:00Z"), line)).toBe(true) // 09:00
    expect(inSendWindow(new Date("2026-12-10T06:59:00Z"), line)).toBe(false) // 08:59
    expect(inSendWindow(new Date("2026-12-10T18:00:00Z"), line)).toBe(false) // 20:00
  })

  it("the day starts at local midnight", () => {
    expect(
      startOfZonedDay(
        new Date("2026-12-10T10:30:00Z"),
        "Africa/Khartoum"
      ).toISOString()
    ).toBe("2026-12-09T22:00:00.000Z")
    // 23:30 UTC is already the next day in Khartoum
    expect(
      startOfZonedDay(
        new Date("2026-12-10T23:30:00Z"),
        "Africa/Khartoum"
      ).toISOString()
    ).toBe("2026-12-10T22:00:00.000Z")
  })
})

describe("auth", () => {
  afterEach(() => {
    delete process.env.SALES_LINE_SECRET
  })

  it("the key and the hook token both come from SALES_LINE_SECRET", () => {
    process.env.SALES_LINE_SECRET = "s3"
    const req = (k: string) =>
      new Request("https://x.test", { headers: { "x-sales-key": k } })
    expect(salesKeyOk(req("s3"))).toBe(true)
    expect(salesKeyOk(req("s33"))).toBe(false)
    expect(salesKeyOk(new Request("https://x.test"))).toBe(false)
    expect(hookTokenOk(hookToken())).toBe(true)
    expect(hookTokenOk("s3")).toBe(false) // the secret itself is not the path token
    expect(hookToken()).toHaveLength(32)
  })
})

describe("webhook payloads", () => {
  it("reads one message or a list, and only upserts", () => {
    const one = { event: "MESSAGES_UPSERT", data: { key: { id: "1" } } }
    const many = {
      event: "messages.upsert",
      data: [{ key: { id: "1" } }, { key: { id: "2" } }],
    }
    expect(messagesOf(one)).toHaveLength(1)
    expect(messagesOf(many)).toHaveLength(2)
    expect(
      messagesOf({ event: "messages.update", data: [{ key: { id: "1" } }] })
    ).toHaveLength(0)
  })

  it("maps receipts and never invents one", () => {
    expect(mapStatus("DELIVERY_ACK")).toBe("delivered")
    expect(mapStatus("read")).toBe("read")
    expect(mapStatus("SERVER_ACK")).toBe("sent")
    expect(mapStatus("???")).toBeNull()
    expect(
      statusUpdatesOf({
        event: "MESSAGES_UPDATE",
        data: { keyId: "A", status: "READ" },
      })
    ).toEqual([{ id: "A", status: "read" }])
  })

  it("finds the words in the usual message shapes", () => {
    expect(messageText({ conversation: " hi " })).toBe("hi")
    expect(messageText({ extendedTextMessage: { text: "link" } })).toBe("link")
    expect(messageText({ imageMessage: { caption: "cap" } })).toBe("cap")
    expect(
      messageText({ ephemeralMessage: { message: { conversation: "x" } } })
    ).toBe("x")
    expect(messageText({ audioMessage: {} })).toBe("")
  })
})
