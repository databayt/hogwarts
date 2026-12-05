"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"
import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { ErrorToast, SuccessToast } from "@/components/atom/toast"
import {
  ACCEPT_IMAGES,
  FileUploader,
  type UploadedFileResult,
} from "@/components/file"
import type { Locale } from "@/components/internationalization/config"
import { DataTable } from "@/components/table/data-table"
import { DataTableToolbar } from "@/components/table/data-table-toolbar"
import { useDataTable } from "@/components/table/use-data-table"

import { contractSign } from "./actions"
import { getContractColumns } from "./columns"
import type { ContractRow, ContractsText } from "./types"

const SIGNED_ACCEPT = { ...ACCEPT_IMAGES, "application/pdf": [".pdf"] }

interface Props {
  rows: ContractRow[]
  t: ContractsText
  lang: Locale
}

export function ContractsTable({ rows, t, lang }: Props) {
  const router = useRouter()
  const [signing, setSigning] = React.useState<ContractRow | null>(null)
  const [files, setFiles] = React.useState<UploadedFileResult[]>([])
  const [busy, setBusy] = React.useState(false)

  const columns = React.useMemo(
    () => getContractColumns(lang, t, setSigning),
    [lang, t]
  )
  const { table } = useDataTable<ContractRow>({
    data: rows,
    columns,
    pageCount: 1,
    initialState: { pagination: { pageIndex: 0, pageSize: rows.length } },
  })

  const confirm = async () => {
    if (!signing) return
    const file = files[0]
    if (!file) return ErrorToast(t.uploadFirst)
    setBusy(true)
    try {
      const r = await contractSign({
        id: signing.id,
        signedFileUrl: file.cdnUrl || file.url,
      })
      if (r.success) {
        SuccessToast(t.signed)
        setSigning(null)
        setFiles([])
        router.refresh()
      } else {
        ErrorToast(r.error.message)
      }
    } catch (e) {
      ErrorToast(e instanceof Error ? e.message : t.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      {signing && (
        <Card className="space-y-3 p-4">
          <p className="text-sm font-medium">
            {t.signHint} — {signing.schoolName}
          </p>
          <FileUploader
            category="DOCUMENT"
            folder="operator/contracts"
            accept={SIGNED_ACCEPT}
            maxFiles={1}
            multiple={false}
            maxSize={10 * 1024 * 1024}
            optimizeImages={false}
            onUploadComplete={setFiles}
            onUploadError={(e: string) => ErrorToast(e)}
          />
          <div className="flex gap-2">
            <Button size="sm" disabled={busy || files.length === 0} onClick={confirm}>
              {t.confirmSign}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSigning(null)
                setFiles([])
              }}
            >
              ×
            </Button>
          </div>
        </Card>
      )}
      <DataTable table={table}>
        <DataTableToolbar table={table} />
      </DataTable>
    </div>
  )
}
