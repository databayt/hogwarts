// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Invoice and receipt wording for the manual-transfer lane (#565). Arabic
 * first, English mirrored; Arabic prevails. Ported from the contract wording
 * in the marketing repo's billing copy so the paper and the contract agree.
 * Nothing account-specific lives here: the transfer account comes from config
 * (BILLING_ACCOUNT_SAR / BILLING_ACCOUNT_SDG), never from source.
 */
import {
  currencyLabel,
  type Currency,
} from "@/components/saas-marketing/pricing/rates"

export type DocLang = "ar" | "en"
export type PayMethod = "stripe" | "transfer" | "bankak"

export const COMPANY_NAME = {
  ar: process.env.BILLING_COMPANY_NAME_AR || "داتابيت المحدودة",
  en: process.env.BILLING_COMPANY_NAME_EN || "Databayt LTD",
}

export const BRAND = {
  ar: { name: "بالقلم", tagline: "نظام إدارة المدارس" },
  en: { name: "Balqalam", tagline: "School management system" },
}

/** The transfer account for a currency, from env; null until configured. */
export function paymentAccount(currency: string): string | null {
  const v =
    currency === "SDG"
      ? process.env.BILLING_ACCOUNT_SDG
      : process.env.BILLING_ACCOUNT_SAR
  const t = v?.trim()
  return t ? t : null
}

/** Minor units -> "6,000 ر.س" / "6,000 SAR". Latin digits in both languages. */
export function formatMinor(
  minor: number,
  currency: string,
  lang: DocLang
): string {
  const major = minor / 100
  const n = major.toLocaleString("en-US", {
    minimumFractionDigits: major % 1 ? 2 : 0,
    maximumFractionDigits: 2,
  })
  return `${n} ${currencyLabel(currency as Currency, lang)}`
}

export function formatDay(d: Date | string, lang: DocLang): string {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-SA" : "en-GB", {
    numberingSystem: "latn",
    calendar: "gregory",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(d))
}

export const COPY = {
  ar: {
    invoice: {
      title: "بالقلم — فاتورة",
      details: "بيانات الفاتورة",
      number: "رقم الفاتورة",
      issued: "تاريخ الإصدار",
      due: "تاريخ الاستحقاق",
      to: "إلى",
      items: "التفاصيل",
      cols: ["#", "البيان", "الأساس", "النسبة", "المبلغ"],
      line: (n: number, of: number) => `اشتراك بالقلم — الدفعة ${n} من ${of}`,
      basis: (students: number, yearly: string) =>
        `${students} طالبًا: ${yearly} في العام`,
      share: (of: number) => `${Math.round(100 / of)}٪`,
      total: "الإجمالي المستحق",
      payment: "طريقة الدفع",
      pay: (m: PayMethod) =>
        m === "bankak"
          ? "يُدفع المبلغ بالجنيه السوداني بسعر البنك يوم الدفع، عبر بنكك، إلى الحساب:"
          : "يُدفع المبلغ بالريال السعودي، بتحويل بنكي إلى الحساب:",
      noAccount: "يُرسل رقم الحساب مع الفاتورة",
      ref: (no: string) => `اكتب رقم الفاتورة ${no} في خانة التعليق عند التحويل.`,
      proof: "بعد التحويل ارفع إثبات التحويل من صفحة الفوترة في لوحة المدرسة.",
    },
    receipt: {
      title: "بالقلم — إيصال سداد",
      details: "بيانات الإيصال",
      number: "رقم الإيصال",
      paidOn: "تاريخ استلام المبلغ",
      from: "استُلم من",
      forInvoice: "عن الفاتورة",
      method: "طريقة الدفع",
      amount: "المبلغ المستلم",
      methods: {
        transfer: "تحويل بنكي",
        bankak: "بنكك",
        stripe: "بطاقة",
      } as Record<string, string>,
      thanks: "شكرًا لكم. استلمت داتابيت المبلغ المذكور أعلاه.",
    },
    footer: "النص العربي هو المعتمد عند الاختلاف.",
    page: "المستند صادر إلكترونيًا ولا يحتاج إلى توقيع.",
  },
  en: {
    invoice: {
      title: "Balqalam — Invoice",
      details: "Invoice details",
      number: "Invoice no.",
      issued: "Issued",
      due: "Due",
      to: "Bill to",
      items: "Details",
      cols: ["#", "Description", "Basis", "Share", "Amount"],
      line: (n: number, of: number) =>
        `Balqalam subscription — instalment ${n} of ${of}`,
      basis: (students: number, yearly: string) =>
        `${students} students: ${yearly} a year`,
      share: (of: number) => `${Math.round(100 / of)}%`,
      total: "Total due",
      payment: "How to pay",
      pay: (m: PayMethod) =>
        m === "bankak"
          ? "Pay in Sudanese pounds at the bank rate on the day, by Bankak, to the account:"
          : "Pay in Saudi riyals, by bank transfer to the account:",
      noAccount: "Account number sent with this invoice",
      ref: (no: string) => `Write the invoice number ${no} in the transfer note.`,
      proof:
        "After transferring, upload the proof from the Billing page of the school dashboard.",
    },
    receipt: {
      title: "Balqalam — Payment Receipt",
      details: "Receipt details",
      number: "Receipt no.",
      paidOn: "Date received",
      from: "Received from",
      forInvoice: "For invoice",
      method: "Payment method",
      amount: "Amount received",
      methods: {
        transfer: "Bank transfer",
        bankak: "Bankak",
        stripe: "Card",
      } as Record<string, string>,
      thanks: "Thank you. Databayt has received the amount above.",
    },
    footer: "The Arabic text prevails in a conflict.",
    page: "Issued electronically; no signature required.",
  },
}

/**
 * The text the operator pastes into WhatsApp or an email with the PDF.
 * Arabic first, English below; the account line only when one is configured.
 */
export function invoiceShareText(input: {
  number: string
  schoolName: string
  instalment: number
  instalments: number
  amount: number
  currency: string
  dueAt: Date
  method: PayMethod
}): string {
  const a = COPY.ar.invoice
  const e = COPY.en.invoice
  const acct = paymentAccount(input.currency)
  const ar = [
    `السلام عليكم ${input.schoolName}،`,
    `نرفق فاتورة بالقلم رقم ${input.number} — الدفعة ${input.instalment} من ${input.instalments}.`,
    `المبلغ: ${formatMinor(input.amount, input.currency, "ar")}`,
    `الاستحقاق: ${formatDay(input.dueAt, "ar")}`,
    acct ? `${a.pay(input.method)}\n${acct}` : a.noAccount,
    a.ref(input.number),
    a.proof,
  ].join("\n")
  const en = [
    `Hello ${input.schoolName},`,
    `Attached is Balqalam invoice ${input.number} — instalment ${input.instalment} of ${input.instalments}.`,
    `Amount: ${formatMinor(input.amount, input.currency, "en")}`,
    `Due: ${formatDay(input.dueAt, "en")}`,
    acct ? `${e.pay(input.method)}\n${acct}` : e.noAccount,
    e.ref(input.number),
    e.proof,
  ].join("\n")
  return `${ar}\n\n———\n\n${en}`
}
