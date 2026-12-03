// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { cache } from "react"

import type { Locale } from "./config"
import {
  flatDictionaries,
  loadFeature,
  loadFeatureDictionaries,
  loadLocale,
  type FeatureDictionaries,
  type FeatureNamespace,
} from "./namespaces"

// Namespace registration lives in ONE place: ./namespaces.ts (shared with the
// client loader). Every exported loader below is wrapped in React cache() so
// repeated calls within a single request reuse one merge.

/** general + school + operator — the core every dashboard route needs. */
const loadCore = (locale: Locale) =>
  Promise.all([
    loadLocale(flatDictionaries.general, locale),
    loadLocale(flatDictionaries.school, locale),
    loadLocale(flatDictionaries.operator, locale),
  ] as const)

/**
 * Build a route-scoped loader: core (general/school/operator, spread flat)
 * plus the given feature namespaces nested under their keys.
 */
const makeRouteDictionary = <K extends FeatureNamespace>(
  name: string,
  keys: readonly K[]
) =>
  cache(async (locale: Locale) => {
    const load = async (loc: Locale) => {
      const [[general, school, operator], features] = await Promise.all([
        loadCore(loc),
        Promise.all(keys.map((k) => loadFeature(k, loc))),
      ])
      const nested = Object.fromEntries(
        keys.map((k, i) => [k, features[i]])
      ) as unknown as { [P in K]: FeatureDictionaries[P] }
      return { ...general, ...school, ...operator, ...nested }
    }
    try {
      return await load(locale)
    } catch {
      console.warn(`Failed to load ${name} dictionary for locale: ${locale}`)
      return await load("en")
    }
  })

// ============================================================================
// Route-Specific Dictionary Loaders (Optimized)
// ============================================================================

/**
 * Marketing pages - only general translations
 * Used for: home page, landing pages, public pages
 */
export const getMarketingDictionary = cache(async (locale: Locale) => {
  try {
    return await loadLocale(flatDictionaries.general, locale)
  } catch {
    console.warn(`Failed to load marketing dictionary for locale: ${locale}`)
    return await flatDictionaries.general.en()
  }
})

/**
 * Auth pages — login, join, reset, new-password, new-verification, error.
 *
 * These pages hand their dictionary to a CLIENT form, and a prop to a client
 * component is serialized into the document. With the full dictionary that
 * was 838 KB of the 1.15 MB `/ar/login` HTML (production, 2026-09-19) — the
 * first screen every teacher and parent opens, on a cold cache. The forms
 * under src/components/auth read four namespaces: `auth`, `common`,
 * `userMenu`, `messages`. Send those and nothing else.
 *
 * Partial by design, typed as the full `Dictionary` like the other
 * route-scoped loaders. An auth form that starts reading another namespace
 * must add it here; the optional-chaining house rule keeps a miss from
 * crashing, but it renders the English fallback.
 */
export const getAuthDictionary = cache(
  async (locale: Locale): Promise<Dictionary> => {
    const load = async (loc: Locale) => {
      const [general, messages] = await Promise.all([
        loadLocale(flatDictionaries.general, loc),
        loadFeature("messages", loc),
      ])
      const { auth, common, userMenu } = general
      return { auth, common, userMenu, messages } as unknown as Dictionary
    }
    try {
      return await load(locale)
    } catch {
      console.warn(`Failed to load auth dictionary for locale: ${locale}`)
      return await load("en")
    }
  }
)

/**
 * Platform core pages - general + school + saas-dashboard + messages
 * Used for: lab, attendance, basic school-dashboard features
 */
export const getPlatformCoreDictionary = makeRouteDictionary("platform core", [
  "messages",
])

/**
 * Lumos pages - school-dashboard core + lumos (spread flat)
 * Used for: course/lesson management pages
 */
export const getStreamDictionary = cache(async (locale: Locale) => {
  const load = async (loc: Locale) => {
    const [[general, school, operator], lumos] = await Promise.all([
      loadCore(loc),
      loadLocale(flatDictionaries.lumos, loc),
    ])
    return { ...general, ...school, ...operator, ...lumos }
  }
  try {
    return await load(locale)
  } catch {
    console.warn(`Failed to load lumos dictionary for locale: ${locale}`)
    return await load("en")
  }
})

/** Library pages - school-dashboard core + library */
export const getLibraryDictionary = makeRouteDictionary("library", ["library"])

/** Banking pages - school-dashboard core + banking */
export const getBankingDictionary = makeRouteDictionary("banking", ["banking"])

/** Finance pages - school-dashboard core + finance */
export const getFinanceDictionary = makeRouteDictionary("finance", ["finance"])

/** Admin pages - school-dashboard core + admin */
export const getAdminDictionary = makeRouteDictionary("admin", ["admin"])

/**
 * Exam pages - school-dashboard core + marking + generate + results
 * Used for: exam management, marking, results pages
 */
export const getExamDictionary = makeRouteDictionary("exam", [
  "marking",
  "generate",
  "results",
])

/** Notification pages - school-dashboard core + notifications */
export const getNotificationDictionary = makeRouteDictionary("notification", [
  "notifications",
])

/** Sales pages - school-dashboard core + sales (leads, CRM, B2B) */
export const getSalesDictionary = makeRouteDictionary("sales", ["sales"])

/**
 * SaaS operator dashboard - core + sales + messages + notifications.
 * `notifications` is deliberate, not drift: the operator bell in
 * saas-header reads dictionary.notifications, and a second fetch inside a
 * client header would cost more than the one code-split chunk.
 */
export const getSaasDashboardDictionary = makeRouteDictionary(
  "saas dashboard",
  ["sales", "messages", "notifications"]
)

/** Attendance pages - school-dashboard core + messages + attendance */
export const getAttendanceDictionary = makeRouteDictionary("attendance", [
  "messages",
  "attendance",
])

/** Compliance pages - school-dashboard core + messages + compliance */
export const getComplianceDictionary = makeRouteDictionary("compliance", [
  "messages",
  "compliance",
])

/** Messaging pages - school-dashboard core + messages + messaging (chat) */
export const getMessagingDictionary = makeRouteDictionary("messaging", [
  "messages",
  "messaging",
])

/** WhatsApp pages - school-dashboard core + messages + whatsapp */
export const getWhatsAppDictionary = makeRouteDictionary("whatsapp", [
  "messages",
  "whatsapp",
])

// ============================================================================
// Full Dictionary Loader (Default)
// ============================================================================

/**
 * Full dictionary - loads all translations
 * Use route-specific loaders above for better performance when needed
 */
export const getDictionary = cache(async (locale: Locale) => {
  const load = async (loc: Locale) => {
    const [general, school, lumos, operator, features] = await Promise.all([
      loadLocale(flatDictionaries.general, loc),
      loadLocale(flatDictionaries.school, loc),
      loadLocale(flatDictionaries.lumos, loc),
      loadLocale(flatDictionaries.operator, loc),
      loadFeatureDictionaries(loc),
    ])
    return { ...general, ...school, ...lumos, ...operator, ...features }
  }
  try {
    return await load(locale)
  } catch {
    console.warn(
      `Failed to load dictionary for locale: ${locale}. Falling back to en.`
    )
    return await load("en")
  }
})

// ============================================================================
// Type Helpers
// ============================================================================

// Main dictionary type (used throughout the app)
export type Dictionary = Awaited<ReturnType<typeof getDictionary>>

/** Podcast (school radio) pages - school-dashboard core + podcast */
export const getPodcastDictionary = makeRouteDictionary("podcast", ["podcast"])

/** Magazine (school digital magazine) pages - school-dashboard core + magazine */
export const getMagazineDictionary = makeRouteDictionary("magazine", [
  "magazine",
])
