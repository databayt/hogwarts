// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Invoice and receipt PDFs for the manual-transfer lane (#565). Pure
 * @react-pdf/renderer trees, Arabic first (right-to-left) with the English
 * mirror under each label; the API routes render them with renderToBuffer.
 */
import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer"

import {
  BRAND,
  COMPANY_NAME,
  COPY,
  formatDay,
  formatMinor,
  paymentAccount,
  type PayMethod,
} from "./copy"

// Helvetica has no Arabic glyphs. Same Rubik file the fee receipt registers;
// only the regular face resolves, so bold reuses it.
const RUBIK_TTF =
  "https://fonts.gstatic.com/s/rubik/v28/iJWZBXyIfDnIV5PNhY1KTN7Z-Yh-B4i1UE80V4bVkA.ttf"
Font.register({
  family: "BillingRubik",
  fonts: [
    { src: RUBIK_TTF, fontWeight: "normal" },
    { src: RUBIK_TTF, fontWeight: "bold" },
  ],
})

const s = StyleSheet.create({
  page: { padding: 40, fontFamily: "BillingRubik", fontSize: 10, color: "#111" },
  head: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    borderBottomWidth: 2,
    borderBottomColor: "#111",
    paddingBottom: 12,
    marginBottom: 18,
  },
  brand: { fontSize: 20, fontWeight: "bold", textAlign: "right" },
  brandEn: { fontSize: 9, color: "#666", textAlign: "left" },
  title: { fontSize: 14, fontWeight: "bold", textAlign: "right" },
  titleEn: { fontSize: 9, color: "#666", textAlign: "right", marginBottom: 12 },
  row: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e5e5",
  },
  labelAr: { textAlign: "right" },
  labelEn: { fontSize: 8, color: "#777", textAlign: "right" },
  value: { textAlign: "left", fontWeight: "bold" },
  section: { marginTop: 16, marginBottom: 6, fontWeight: "bold", textAlign: "right" },
  tableHead: {
    flexDirection: "row-reverse",
    backgroundColor: "#f3f3f3",
    paddingVertical: 5,
    paddingHorizontal: 4,
  },
  tableRow: {
    flexDirection: "row-reverse",
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e5e5",
  },
  cellNo: { width: "7%", textAlign: "right" },
  cellDesc: { width: "33%", textAlign: "right" },
  cellBasis: { width: "28%", textAlign: "right" },
  cellShare: { width: "12%", textAlign: "right" },
  cellAmt: { width: "20%", textAlign: "left" },
  total: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 2,
    borderTopColor: "#111",
    fontSize: 13,
    fontWeight: "bold",
  },
  account: {
    marginTop: 6,
    padding: 8,
    backgroundColor: "#f7f7f7",
    textAlign: "left",
  },
  p: { textAlign: "right", marginTop: 4 },
  pEn: { textAlign: "left", marginTop: 2, fontSize: 8, color: "#555" },
  foot: {
    position: "absolute",
    bottom: 28,
    left: 40,
    right: 40,
    textAlign: "center",
    fontSize: 8,
    color: "#888",
  },
})

function Head({ titleAr, titleEn }: { titleAr: string; titleEn: string }) {
  return (
    <>
      <View style={s.head}>
        <View>
          <Text style={s.brand}>{BRAND.ar.name}</Text>
          <Text style={s.brandEn}>{BRAND.en.name}</Text>
        </View>
        <View>
          <Text style={s.p}>{COMPANY_NAME.ar}</Text>
          <Text style={s.pEn}>{COMPANY_NAME.en}</Text>
        </View>
      </View>
      <Text style={s.title}>{titleAr}</Text>
      <Text style={s.titleEn}>{titleEn}</Text>
    </>
  )
}

function Field({
  ar,
  en,
  value,
}: {
  ar: string
  en: string
  value: string
}) {
  return (
    <View style={s.row}>
      <View>
        <Text style={s.labelAr}>{ar}</Text>
        <Text style={s.labelEn}>{en}</Text>
      </View>
      <Text style={s.value}>{value}</Text>
    </View>
  )
}

export interface InvoicePdfData {
  number: string
  issuedAt: Date
  dueAt: Date
  schoolName: string
  instalment: number
  instalments: number
  amount: number
  currency: string
  students: number
  yearlyTotal: number
  method: PayMethod
}

export function InvoiceDocument({ data }: { data: InvoicePdfData }) {
  const a = COPY.ar.invoice
  const e = COPY.en.invoice
  const acct = paymentAccount(data.currency)
  const yearly = (l: "ar" | "en") =>
    formatMinor(data.yearlyTotal, data.currency, l)
  return (
    <Document title={data.number}>
      <Page size="A4" style={s.page}>
        <Head titleAr={a.title} titleEn={e.title} />
        <Field ar={a.number} en={e.number} value={data.number} />
        <Field ar={a.issued} en={e.issued} value={formatDay(data.issuedAt, "en")} />
        <Field ar={a.due} en={e.due} value={formatDay(data.dueAt, "en")} />
        <Field ar={a.to} en={e.to} value={data.schoolName} />

        <Text style={s.section}>
          {a.items} / {e.items}
        </Text>
        <View style={s.tableHead}>
          <Text style={s.cellNo}>#</Text>
          <Text style={s.cellDesc}>{a.cols[1]}</Text>
          <Text style={s.cellBasis}>{a.cols[2]}</Text>
          <Text style={s.cellShare}>{a.cols[3]}</Text>
          <Text style={s.cellAmt}>{a.cols[4]}</Text>
        </View>
        <View style={s.tableRow}>
          <Text style={s.cellNo}>{data.instalment}</Text>
          <View style={s.cellDesc}>
            <Text>{a.line(data.instalment, data.instalments)}</Text>
            <Text style={s.labelEn}>
              {e.line(data.instalment, data.instalments)}
            </Text>
          </View>
          <View style={s.cellBasis}>
            <Text>{a.basis(data.students, yearly("ar"))}</Text>
            <Text style={s.labelEn}>{e.basis(data.students, yearly("en"))}</Text>
          </View>
          <Text style={s.cellShare}>{a.share(data.instalments)}</Text>
          <Text style={s.cellAmt}>
            {formatMinor(data.amount, data.currency, "en")}
          </Text>
        </View>

        <View style={s.total}>
          <Text>
            {a.total} / {e.total}
          </Text>
          <Text>{formatMinor(data.amount, data.currency, "en")}</Text>
        </View>

        <Text style={s.section}>
          {a.payment} / {e.payment}
        </Text>
        <Text style={s.p}>{a.pay(data.method)}</Text>
        <Text style={s.pEn}>{e.pay(data.method)}</Text>
        {acct ? (
          <Text style={s.account}>{acct}</Text>
        ) : (
          <Text style={s.p}>
            {a.noAccount} / {e.noAccount}
          </Text>
        )}
        <Text style={s.p}>{a.ref(data.number)}</Text>
        <Text style={s.pEn}>{e.ref(data.number)}</Text>

        <Text style={s.foot}>
          {COPY.ar.footer} · {COPY.en.footer}
        </Text>
      </Page>
    </Document>
  )
}

export interface ReceiptPdfData {
  number: string
  paidAt: Date
  schoolName: string
  invoiceNumber: string
  amount: number
  currency: string
  method: string
}

export function ReceiptDocument({ data }: { data: ReceiptPdfData }) {
  const a = COPY.ar.receipt
  const e = COPY.en.receipt
  const m = data.method in a.methods ? data.method : "transfer"
  return (
    <Document title={data.number}>
      <Page size="A4" style={s.page}>
        <Head titleAr={a.title} titleEn={e.title} />
        <Field ar={a.number} en={e.number} value={data.number} />
        <Field ar={a.paidOn} en={e.paidOn} value={formatDay(data.paidAt, "en")} />
        <Field ar={a.from} en={e.from} value={data.schoolName} />
        <Field ar={a.forInvoice} en={e.forInvoice} value={data.invoiceNumber} />
        <Field
          ar={a.method}
          en={e.method}
          value={`${a.methods[m]} / ${e.methods[m]}`}
        />
        <View style={s.total}>
          <Text>
            {a.amount} / {e.amount}
          </Text>
          <Text>{formatMinor(data.amount, data.currency, "en")}</Text>
        </View>
        <Text style={s.p}>{a.thanks}</Text>
        <Text style={s.pEn}>{e.thanks}</Text>
        <Text style={s.foot}>
          {COPY.ar.page} · {COPY.en.page} · {COPY.ar.footer} {COPY.en.footer}
        </Text>
      </Page>
    </Document>
  )
}
