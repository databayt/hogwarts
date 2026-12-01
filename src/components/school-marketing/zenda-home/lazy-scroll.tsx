"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// The zenda scroll sections animate with GSAP + ScrollTrigger (+ MotionPath).
// Their drivers render nothing — the text they animate is server-rendered by
// the section next to them — so they can arrive after hydration without
// touching SEO or first paint. Loaded here with `ssr: false` (only allowed
// from a Client Component) so ScrollTrigger / MotionPathPlugin leave the
// initial JS and are fetched once the page is interactive.
import dynamic from "next/dynamic"

export const BenefitsScroll = dynamic(
  () => import("./benefits-scroll").then((m) => m.BenefitsScroll),
  { ssr: false }
)
export const FeaturesScroll = dynamic(
  () => import("./features-scroll").then((m) => m.FeaturesScroll),
  { ssr: false }
)
export const HiwScroll = dynamic(
  () => import("./hiw-scroll").then((m) => m.HiwScroll),
  { ssr: false }
)
export const RewardsScroll = dynamic(
  () => import("./rewards-scroll").then((m) => m.RewardsScroll),
  { ssr: false }
)
export const SchoolsScroll = dynamic(
  () => import("./schools-scroll").then((m) => m.SchoolsScroll),
  { ssr: false }
)
