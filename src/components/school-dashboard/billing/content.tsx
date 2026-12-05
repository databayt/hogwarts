// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Suspense } from "react"

import { type Locale } from "@/components/internationalization/config"
import { type getDictionary } from "@/components/internationalization/dictionaries"

import {
  getBillingPreferences,
  getBillingStats,
  getInvoices,
  getPaymentMethods,
  getSubscriptionDetails,
  getSubscriptionTiers,
  getTransferInvoices,
} from "./actions"
import { BillingDashboard } from "./billing-dashboard"
import { TransferInvoices } from "./transfer-invoices"

interface BillingContentProps {
  dictionary: Awaited<ReturnType<typeof getDictionary>>
  lang: Locale
}

export default async function BillingContent({
  dictionary,
  lang,
}: BillingContentProps) {
  const [
    subscriptionResult,
    tiersResult,
    statsResult,
    invoicesResult,
    paymentMethodsResult,
    preferencesResult,
    transferResult,
  ] = await Promise.all([
    getSubscriptionDetails().catch(() => ({
      success: false as const,
      error: "Failed",
    })),
    getSubscriptionTiers().catch(() => ({
      success: false as const,
      error: "Failed",
    })),
    getBillingStats().catch(() => ({
      success: false as const,
      error: "Failed",
    })),
    getInvoices().catch(() => ({
      success: false as const,
      error: "Failed",
    })),
    getPaymentMethods().catch(() => ({
      success: false as const,
      error: "Failed",
    })),
    getBillingPreferences().catch(() => ({
      success: false as const,
      error: "Failed",
    })),
    getTransferInvoices().catch(() => ({
      success: false as const,
      error: "Failed",
    })),
  ])

  const subscription = subscriptionResult.success
    ? subscriptionResult.data
    : null
  const tiers = tiersResult.success ? tiersResult.data : []
  const stats = statsResult.success ? statsResult.data : null
  const invoices = invoicesResult.success ? invoicesResult.data.invoices : []
  const paymentMethods = paymentMethodsResult.success
    ? paymentMethodsResult.data
    : []
  const preferences = preferencesResult.success ? preferencesResult.data : null
  const transferInvoices = transferResult.success ? transferResult.data : []

  return (
    <Suspense
      fallback={
        <div className="text-muted-foreground py-8 text-center">
          {dictionary.schoolConsole.billing.sdk.dashboard.loading}
        </div>
      }
    >
      {transferInvoices.length > 0 && (
        <div className="mb-6">
          <TransferInvoices
            invoices={transferInvoices}
            t={dictionary.schoolConsole.billing.transfer}
            lang={lang}
          />
        </div>
      )}
      <BillingDashboard
        subscription={
          subscription ? JSON.parse(JSON.stringify(subscription)) : null
        }
        tiers={JSON.parse(JSON.stringify(tiers))}
        stats={stats ? JSON.parse(JSON.stringify(stats)) : null}
        invoices={JSON.parse(JSON.stringify(invoices))}
        paymentMethods={JSON.parse(JSON.stringify(paymentMethods))}
        preferences={
          preferences ? JSON.parse(JSON.stringify(preferences)) : null
        }
        lang={lang}
      />
    </Suspense>
  )
}
