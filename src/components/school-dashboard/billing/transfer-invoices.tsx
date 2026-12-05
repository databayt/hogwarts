"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"
import { useRouter } from "next/navigation"
import { Download, Upload } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { ErrorToast, SuccessToast } from "@/components/atom/toast"
import {
  ACCEPT_IMAGES,
  FileUploader,
  type UploadedFileResult,
} from "@/components/file"
import { currencyLabel } from "@/components/saas-marketing/pricing/rates"
import type { Currency } from "@/components/saas-marketing/pricing/rates"
import {
  fill,
  formatConsoleDate,
} from "@/components/school-dashboard/school/format"

import { submitTransferProof } from "./actions"
import type { TransferInvoice } from "./types"

type Text = {
  title: string
  description: string
  empty: string
  number: string
  instalmentOf: string
  amount: string
  dueOn: string
  statuses: Record<string, string>
  downloadInvoice: string
  downloadReceipt: string
  uploadProof: string
  proofAmount: string
  proofHint: string
  submit: string
  sent: string
  pendingProof: string
  rejectedProof: string
  failed: string
  uploadFirst: string
  cancel: string
}

const PROOF_ACCEPT = { ...ACCEPT_IMAGES, "application/pdf": [".pdf"] }

/** Latin digits in both languages, the currency written the site's way. */
function money(minor: number, currency: string, lang: string): string {
  const major = minor / 100
  const n = major.toLocaleString("en-US", {
    minimumFractionDigits: major % 1 ? 2 : 0,
    maximumFractionDigits: 2,
  })
  return `${n} ${currencyLabel(currency as Currency, lang)}`
}

interface Props {
  invoices: TransferInvoice[]
  t: Text
  lang: string
}

export function TransferInvoices({ invoices, t, lang }: Props) {
  const router = useRouter()
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [files, setFiles] = React.useState<UploadedFileResult[]>([])
  const [amount, setAmount] = React.useState(0)
  const [busy, setBusy] = React.useState(false)

  if (invoices.length === 0) return null

  const start = (inv: TransferInvoice) => {
    setOpenId(inv.id)
    setFiles([])
    setAmount((inv.amountDue - inv.amountPaid) / 100)
  }

  const send = async (inv: TransferInvoice) => {
    const file = files[0]
    if (!file) return ErrorToast(t.uploadFirst)
    setBusy(true)
    try {
      const r = await submitTransferProof({
        invoiceId: inv.id,
        amount: Math.round(amount * 100),
        fileName: file.fileId,
        fileUrl: file.cdnUrl || file.url,
      })
      if (r.success) {
        SuccessToast(t.sent)
        setOpenId(null)
        setFiles([])
        router.refresh()
      } else {
        ErrorToast(t.failed)
      }
    } catch {
      ErrorToast(t.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.title}</CardTitle>
        <CardDescription>{t.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {invoices.map((inv) => {
          const pending = inv.receipts.some((r) => r.status === "pending")
          const rejected =
            !pending && inv.receipts[0]?.status === "rejected" && inv.status === "open"
          const statusKey = inv.overdue ? "overdue" : inv.status
          return (
            <div key={inv.id} className="space-y-3 border-b pb-4 last:border-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium">
                    {t.number} {inv.number}
                  </p>
                  <p className="text-muted-foreground text-sm">
                    {inv.instalment && inv.instalments
                      ? fill(t.instalmentOf, {
                          n: String(inv.instalment),
                          of: String(inv.instalments),
                        })
                      : null}
                    {inv.dueAt
                      ? ` · ${fill(t.dueOn, {
                          date: formatConsoleDate(inv.dueAt, lang),
                        })}`
                      : null}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-end">
                    <p className="font-medium tabular-nums">
                      {money(inv.amountDue, inv.currency, lang)}
                    </p>
                    <Badge
                      variant={
                        inv.status === "paid"
                          ? "default"
                          : inv.overdue
                            ? "destructive"
                            : "outline"
                      }
                      className="mt-1"
                    >
                      {t.statuses[statusKey] ?? statusKey}
                    </Badge>
                  </div>
                  {inv.pdfUrl && (
                    <Button variant="ghost" size="sm" asChild>
                      <a
                        href={inv.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={t.downloadInvoice}
                        title={t.downloadInvoice}
                      >
                        <Download className="h-4 w-4" />
                      </a>
                    </Button>
                  )}
                </div>
              </div>

              {inv.receipts
                .filter((r) => r.pdfUrl)
                .map((r) => (
                  <a
                    key={r.id}
                    href={r.pdfUrl!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary block text-sm hover:underline"
                  >
                    {t.downloadReceipt} · {r.number}
                  </a>
                ))}

              {pending && (
                <p className="text-muted-foreground text-sm">{t.pendingProof}</p>
              )}
              {rejected && (
                <p className="text-destructive text-sm">{t.rejectedProof}</p>
              )}

              {inv.status === "open" && !pending && openId !== inv.id && (
                <Button size="sm" variant="outline" onClick={() => start(inv)}>
                  <Upload className="me-2 h-4 w-4" />
                  {t.uploadProof}
                </Button>
              )}

              {openId === inv.id && (
                <div className="space-y-3">
                  <div className="max-w-xs">
                    <label className="text-muted-foreground mb-1 block text-xs">
                      {t.proofAmount} ({currencyLabel(inv.currency as Currency, lang)})
                    </label>
                    <Input
                      className="h-8"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      value={amount}
                      onChange={(e) => setAmount(Number(e.target.value))}
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">{t.proofHint}</p>
                  <FileUploader
                    category="DOCUMENT"
                    folder="billing/transfer-proofs"
                    accept={PROOF_ACCEPT}
                    maxFiles={1}
                    multiple={false}
                    maxSize={5 * 1024 * 1024}
                    optimizeImages={false}
                    onUploadComplete={setFiles}
                    onUploadError={(e: string) => ErrorToast(e)}
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={busy || files.length === 0 || amount <= 0}
                      onClick={() => send(inv)}
                    >
                      {t.submit}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setOpenId(null)}
                    >
                      {t.cancel}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
