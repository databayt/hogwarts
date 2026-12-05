"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { ColumnDef } from "@tanstack/react-table"

import { formatCurrency, formatDate } from "@/lib/i18n-format"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ErrorToast, SuccessToast } from "@/components/atom/toast"
import type { Locale } from "@/components/internationalization/config"
import { DataTableColumnHeader } from "@/components/table/data-table-column-header"

import { contractMarkSent } from "./actions"
import type { ContractRow, ContractsText } from "./types"

export function getContractColumns(
  lang: Locale,
  t: ContractsText,
  onSign: (row: ContractRow) => void
): ColumnDef<ContractRow>[] {
  return [
    {
      accessorKey: "schoolName",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t.school} />
      ),
      meta: { label: t.school, variant: "text" },
    },
    {
      accessorKey: "students",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t.students} />
      ),
      cell: ({ getValue }) => (
        <span className="tabular-nums">{getValue<number>()}</span>
      ),
      meta: { label: t.students, variant: "number" },
    },
    {
      accessorKey: "yearlyTotal",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t.yearlyTotal} />
      ),
      cell: ({ row, getValue }) => (
        <span className="tabular-nums">
          {formatCurrency(getValue<number>() / 100, lang, row.original.currency)}
        </span>
      ),
      meta: { label: t.yearlyTotal, variant: "number" },
    },
    {
      accessorKey: "collected",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t.collected} />
      ),
      cell: ({ row, getValue }) => (
        <span className="tabular-nums">
          {formatCurrency(getValue<number>() / 100, lang, row.original.currency)}
        </span>
      ),
      meta: { label: t.collected, variant: "number" },
    },
    {
      accessorKey: "status",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t.status} />
      ),
      cell: ({ getValue }) => {
        const v = getValue<string>()
        return (
          <Badge
            variant={
              v === "ACTIVE" || v === "SIGNED"
                ? "default"
                : v === "ENDED"
                  ? "destructive"
                  : "secondary"
            }
          >
            {t.statuses[v] ?? v}
          </Badge>
        )
      },
      meta: {
        label: t.status,
        variant: "select",
        options: Object.entries(t.statuses).map(([value, label]) => ({
          value,
          label,
        })),
      },
    },
    {
      accessorKey: "startsAt",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title={t.startsAt} />
      ),
      cell: ({ getValue }) => (
        <span className="text-muted-foreground text-xs tabular-nums">
          {formatDate(getValue<string>(), lang)}
        </span>
      ),
      meta: { label: t.startsAt, variant: "text" },
    },
    {
      id: "actions",
      header: () => <span className="sr-only">{t.actions}</span>,
      cell: ({ row }) => {
        const c = row.original
        return (
          <div className="flex gap-2">
            {c.status === "DRAFT" && (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  const r = await contractMarkSent({ id: c.id })
                  if (r.success) {
                    SuccessToast(t.sent)
                    window.location.reload()
                  } else ErrorToast(r.error.message)
                }}
              >
                {t.markSent}
              </Button>
            )}
            {(c.status === "DRAFT" || c.status === "SENT") && (
              <Button size="sm" onClick={() => onSign(c)}>
                {t.sign}
              </Button>
            )}
            {c.signedFileUrl && (
              <Button size="sm" variant="outline" asChild>
                <a
                  href={c.signedFileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t.signedCopy}
                </a>
              </Button>
            )}
          </div>
        )
      },
    },
  ]
}
