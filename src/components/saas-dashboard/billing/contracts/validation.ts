// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { z } from "zod"

/**
 * Contract input. There is deliberately NO price field: the yearly total is
 * computed from rates.ts by the action, never typed by hand.
 */
export const contractCreateSchema = z
  .object({
    schoolId: z.string().min(1),
    students: z.coerce.number().int().min(1).max(200000),
    market: z
      .string()
      .trim()
      .min(2)
      .max(3)
      .transform((v) => v.toUpperCase()),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    trialMonths: z.coerce.number().int().min(0).max(6).optional(),
    crmCompanyId: z.string().trim().min(1).optional(),
  })
  .refine((v) => v.endsAt > v.startsAt, {
    message: "The contract must end after it starts",
    path: ["endsAt"],
  })

export const contractIdSchema = z.object({ id: z.string().min(1) })

export const contractSignSchema = z.object({
  id: z.string().min(1),
  signedFileUrl: z.string().url(),
  signedAt: z.coerce.date().optional(),
})

export type ContractCreateInput = z.input<typeof contractCreateSchema>
