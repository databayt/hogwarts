// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import React from "react"
import Link from "next/link"

import { env } from "@/env.mjs"
import { cn } from "@/lib/utils"
import type { Locale } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"

import { buttonVariants } from "../ui/button"
import { DemoLink } from "./demo-link"
import { HeroIllustration } from "./hero-illustration"

interface HeroProps {
  dictionary?: Dictionary
  lang?: Locale
}

const Hero = ({ dictionary, lang }: HeroProps) => {
  const isRTL = lang === "ar"
  const heroDict = dictionary?.marketing?.hero || {
    title: "The complete\nplatform for\nschools and\nteaching.",
    subtitle:
      "Raising the performance of the educational institution through one unified platform that brings every administrative, academic and financial operation under a single roof — giving administrators, teachers and parents full control, a modern experience and the precise insight that supports decision-making.",
    appointment: "Get Started",
    liveDemo: "Live Demo",
  }

  // Construct demo URL based on environment
  const getDemoUrl = () => {
    // If demo URL is explicitly configured, use it
    if (env.NEXT_PUBLIC_DEMO_URL) {
      return `${env.NEXT_PUBLIC_DEMO_URL}/${lang || "en"}`
    }

    // Fallback to constructing from root domain for local development
    const rootDomain = env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost:3000"
    const isLocal = rootDomain.includes("localhost")
    const protocol = isLocal ? "http" : "https"

    if (isLocal) {
      // For localhost, keep the current behavior
      return `${protocol}://demo.${rootDomain}/${lang || "en"}`
    }

    // For production domains, extract base domain (e.g., ed.databayt.org -> databayt.org)
    const parts = rootDomain.split(".")
    const baseDomain =
      parts.length >= 2 ? parts.slice(-2).join(".") : rootDomain

    return `${protocol}://demo.${baseDomain}/${lang || "en"}`
  }

  // Split title by newlines to render each line as a block
  const titleLines = (heroDict.title || "").split("\n")

  return (
    <section id="hero" className="bg-background" dir={isRTL ? "rtl" : "ltr"}>
      <div className="flex min-h-[calc(100vh-3.5rem)] flex-col items-start justify-center gap-6 py-8 md:gap-8 lg:flex-row lg:items-center lg:gap-16 lg:py-0">
        {/* Illustration - shown first on mobile (column), second on desktop (row) */}
        <div className="flex items-center justify-center lg:order-2 lg:flex-1 lg:justify-end">
          <HeroIllustration />
        </div>

        {/* Content */}
        <div className="flex flex-col items-start space-y-8 text-start lg:order-1 lg:flex-1">
          <h1
            className={cn(
              "font-heading font-black tracking-tight",
              // Arabic needs looser leading than the Latin lockup — the
              // hamza/madda on a following line collides with the descenders
              // above it at the default h1 line-height.
              isRTL
                ? "text-5xl leading-[1.3] md:text-6xl lg:text-6xl xl:text-7xl"
                : "text-5xl md:text-6xl lg:text-6xl xl:text-7xl"
            )}
          >
            {titleLines.map((line, index) => (
              <span key={index} className="block">
                {line}
              </span>
            ))}
          </h1>

          {heroDict.subtitle ? (
            <p className="text-muted-foreground max-w-xl leading-relaxed">
              {heroDict.subtitle}
            </p>
          ) : null}

          <div className="flex flex-row gap-3">
            <Link
              href={`/${lang || "en"}/onboarding?door=site-hero-start`}
              className={cn(buttonVariants({ size: "lg" }))}
            >
              {heroDict.appointment}
            </Link>
            <DemoLink
              fallbackHref={getDemoUrl()}
              lang={lang || "en"}
              className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
            >
              {heroDict.liveDemo || "Live Demo"}
            </DemoLink>
          </div>
        </div>
      </div>
    </section>
  )
}

export default Hero
