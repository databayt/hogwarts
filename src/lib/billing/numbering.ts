// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Document numbers (#565): invoices BQ-YYYY-NNNN, receipts BQR-YYYY-NNNN, one
 * counter per (kind, year). `nextNumber` must run INSIDE the transaction that
 * writes the document, so a rollback hands the number back and the series
 * never has a hole.
 */

export type NumberKind = "invoice" | "receipt"

const PREFIX: Record<NumberKind, string> = {
  invoice: "BQ",
  receipt: "BQR",
}

export function formatNumber(kind: NumberKind, year: number, n: number): string {
  return `${PREFIX[kind]}-${year}-${String(n).padStart(4, "0")}`
}

/** The slice of a Prisma transaction client the counter needs. */
export interface SequenceClient {
  $queryRaw<T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T>
}

/**
 * Take the next number for (kind, year). One INSERT ... ON CONFLICT DO UPDATE
 * ... RETURNING statement: atomic on the unique (kind, year) row, and — unlike
 * an upsert that retries on a unique violation — it cannot abort the
 * surrounding Postgres transaction when two writers race on a new year.
 */
export async function nextNumber(
  tx: SequenceClient,
  kind: NumberKind,
  year: number
): Promise<string> {
  const rows = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "billing_sequences" ("id", "kind", "year", "last")
    VALUES (${crypto.randomUUID()}, ${kind}, ${year}, 1)
    ON CONFLICT ("kind", "year")
    DO UPDATE SET "last" = "billing_sequences"."last" + 1
    RETURNING "last"`
  const last = rows[0]?.last
  if (typeof last !== "number") throw new Error("Numbering failed")
  return formatNumber(kind, year, last)
}
