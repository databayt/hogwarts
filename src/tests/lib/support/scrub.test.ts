import { describe, expect, it } from "vitest"

import { asciiDigits, normalizeArabic, scrub } from "@/lib/support/scrub"

const kinds = (text: string, roster?: string[]) =>
  scrub(text, { roster }).hits.map((h) => h.kind)

describe("scrub — phones", () => {
  it.each([
    "call +249 912 345 678 please",
    "واتساب +971501234567",
    "رقمه 0912345678",
    "ring +20 100 123 4567",
    "0912-345-678",
    "رقمي ٠٩١٢٣٤٥٦٧٨",
    "رقمي ۰۹۱۲۳۴۵۶۷۸",
    "+٢٤٩ ٩١٢ ٣٤٥ ٦٧٨",
  ])("rejects %s", (text) => {
    expect(kinds(text)).toContain("phone")
  })
})

describe("scrub — emails", () => {
  it("rejects an email", () => {
    expect(kinds("write to teacher@school.edu.sd now")).toEqual(["email"])
  })
  it("rejects an Arabic-text email", () => {
    expect(kinds("راسلني على a.b@gmail.com")).toEqual(["email"])
  })
})

describe("scrub — codes and PINs", () => {
  it("rejects a 6-digit login code", () => {
    expect(kinds("the code is 260099")).toEqual(["code"])
  })
  it("rejects a 5-digit and an Arabic-Indic code", () => {
    expect(kinds("code 12345")).toEqual(["code"])
    expect(kinds("الرمز ٢٦٠٠٩٩")).toEqual(["code"])
  })
  it.each([
    "PIN 4821",
    "pin: 4821",
    "رمز الدخول 4821",
    "كلمة المرور ٤٨٢١",
    "كلمه المرور هي 4821",
    "password is 4821",
    "الرقم السري: 4821",
  ])("rejects a PIN in %s", (text) => {
    expect(kinds(text)).toContain("pin")
  })
})

describe("scrub — roster", () => {
  const roster = ["محمد أحمد عثمان", "فاطمة", "John Smith", "Al"]

  it("rejects a full name, normalised", () => {
    expect(kinds("حل مشكلة محمد احمد عثمان في الدخول", roster)).toEqual([
      "name",
    ])
  })
  it("folds hamza, ta marbuta and tashkeel", () => {
    expect(kinds("أرسلت إلى فَاطِمَه", roster)).toEqual(["name"])
    expect(kinds("فاطمة", ["فاطمه"])).toEqual(["name"])
  })
  it("rejects a prefixed given name", () => {
    expect(kinds("سلّمنا الدرجات لفاطمة", roster)).toEqual(["name"])
  })
  it("rejects a Latin name, any case", () => {
    expect(kinds("ask JOHN smith about it", roster)).toEqual(["name"])
  })
  it("matches whole tokens only", () => {
    expect(kinds("the johnsmithson file", roster)).toEqual([])
    expect(kinds("فاطمية", roster)).toEqual([])
  })
  it("ignores roster entries under 3 chars", () => {
    expect(kinds("Al Ibda school", roster)).toEqual([])
  })
  it("a partial full name is not a hit", () => {
    expect(kinds("محمد", ["محمد أحمد عثمان"])).toEqual([])
  })
})

describe("scrub — passes ordinary text", () => {
  it.each([
    "Upgrade to version 1.4.0 and retry",
    "The class starts at 16:00",
    "In 2026 the term ends on 2026-11-29",
    "الإصدار 1.4.0 يعمل في ٢٠٢٦",
    "اضغط **حفظ** ثم اختر الشعبة 5",
    "Press Save, then wait 30 seconds",
    "Up to 250 students, 24 SAR each, 6,000 SAR yearly",
  ])("passes %s", (text) => {
    expect(scrub(text, { roster: ["محمد", "John Smith"] })).toEqual({
      ok: true,
      hits: [],
    })
  })
})

describe("helpers", () => {
  it("maps both Arabic digit sets", () => {
    expect(asciiDigits("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789 0123456789")
  })
  it("normalizeArabic folds", () => {
    expect(normalizeArabic("إِبْرَاهِيمُ مَدْرَسَة")).toBe("ابراهيم مدرسه")
  })
  it("never echoes a full secret", () => {
    const [hit] = scrub("code 260099").hits
    expect(hit!.sample).not.toContain("260099")
  })
})

describe("scrub — Arabic words that look like names", () => {
  it("«على» is a preposition, not the name «علي»", () => {
    expect(kinds("اضغط على زر الدخول", ["علي"])).toEqual([])
    expect(kinds("كلم علي في المجموعة", ["علي"])).toEqual(["name"])
  })
  it("a lone everyday word on the roster never blocks", () => {
    expect(kinds("ولي الأمر يرى نور الشاشة", ["نور", "ولي"])).toEqual([])
    expect(kinds("نور أحمد غابت", ["نور أحمد"])).toEqual(["name"])
  })
  it("allow lets the team's own names through", () => {
    expect(scrub("Ali answers", { roster: ["Ali"], allow: ["Ali"] }).ok).toBe(
      true
    )
  })
})
