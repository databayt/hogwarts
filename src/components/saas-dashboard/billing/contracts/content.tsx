// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { db } from "@/lib/db"
import type { Locale } from "@/components/internationalization/config"
import type { getDictionary } from "@/components/internationalization/dictionaries"
import { EmptyState } from "@/components/saas-dashboard/common/empty-state"

import { getContracts } from "./actions"
import { ContractForm } from "./form"
import { ContractsTable } from "./table"

interface Props {
  dictionary: Awaited<ReturnType<typeof getDictionary>>
  lang: Locale
}

/** The operator's Contracts tab: create, send, sign (platform admin only). */
export async function ContractsContent({ dictionary, lang }: Props) {
  const t = dictionary.operator.billing.contracts
  const [result, schools] = await Promise.all([
    getContracts(),
    db.school.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
      take: 1000,
    }),
  ])
  const rows = result.success ? result.data : []

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">{t.description}</p>
      <ContractForm schools={schools} t={t} />
      {rows.length > 0 ? (
        <ContractsTable rows={rows} t={t} lang={lang} />
      ) : (
        <EmptyState title={t.empty} description={t.emptyHint} />
      )}
    </div>
  )
}
