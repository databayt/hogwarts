// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

export type ContractRow = {
  id: string
  schoolId: string
  schoolName: string
  students: number
  market: string
  currency: string
  /** Minor units. */
  yearlyTotal: number
  status: string
  startsAt: string
  endsAt: string
  signedFileUrl: string | null
  /** Minor units. */
  collected: number
  invoiceCount: number
}

/** The operator.billing.contracts dictionary subtree. */
export type ContractsText = {
  tab: string
  title: string
  description: string
  empty: string
  emptyHint: string
  new: string
  school: string
  chooseSchool: string
  students: string
  market: string
  marketSA: string
  marketSD: string
  startsAt: string
  endsAt: string
  trialMonths: string
  crmCompanyId: string
  create: string
  created: string
  yearlyTotal: string
  status: string
  collected: string
  actions: string
  markSent: string
  sent: string
  sign: string
  signHint: string
  confirmSign: string
  signed: string
  signedCopy: string
  invoicesCreated: string
  uploadFirst: string
  failed: string
  statuses: Record<string, string>
}
