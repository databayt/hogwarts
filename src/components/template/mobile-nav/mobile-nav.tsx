"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"
import Link, { LinkProps } from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { SpotlightSearch } from "@/components/atom/generic-command-menu/spotlight-search"
import type { Role } from "@/components/atom/generic-command-menu/types"
import { TOOLBAR_BUTTON, TOOLBAR_ICON } from "@/components/atom/toolbar-size"
import { UserButton } from "@/components/auth/user-button"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { LanguageSwitcher } from "@/components/internationalization/language-switcher"
import { MessageMailIcon } from "@/components/school-dashboard/messaging/mail-icon"
import { NotificationBellIconCompact } from "@/components/school-dashboard/notifications/bell-icon"
import type { School } from "@/components/school-marketing/types"
import { ModeSwitcher } from "@/components/template/marketing-header/mode-switcher"

export interface NavItem {
  href: string
  label: string
  disabled?: boolean
}

export interface NavSection {
  title: string
  items: { title: string; href: string; disabled?: boolean }[]
}

interface MobileNavProps {
  items?: NavItem[]
  sections?: NavSection[]
  className?: string
  dictionary?: Dictionary
  locale?: string
  homeHref?: string
  brandName?: string
  // Toolbar props for mobile
  school?: School
  notificationsUrl?: string
  messagesUrl?: string
  currentPath?: string
  role?: Role
  subdomain?: string
  // Marketing mode - show basic actions without school-dashboard toolbar
  showMarketingActions?: boolean
}

export function MobileNav({
  items = [],
  sections,
  className,
  dictionary,
  locale = "en",
  homeHref = "/",
  school,
  notificationsUrl,
  messagesUrl,
  currentPath,
  role,
  subdomain,
  showMarketingActions,
}: MobileNavProps) {
  const [open, setOpen] = React.useState(false)
  const pathname = usePathname()

  // Check if toolbar props are provided (school-dashboard mode)
  const showToolbar = !!(notificationsUrl || messagesUrl || subdomain)

  // Determine contextual section based on route
  const currentSection = sections?.find((s) =>
    s.items.some((item) => pathname?.includes(item.href))
  )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className={cn(
            "extend-touch-target h-8 touch-manipulation items-center justify-start gap-2.5 !p-0 hover:bg-transparent focus-visible:bg-transparent focus-visible:ring-0 active:bg-transparent dark:hover:bg-transparent",
            className
          )}
        >
          {/* Animated hamburger */}
          <div className="relative flex h-8 w-4 items-center justify-center">
            <div className="relative size-4">
              <span
                className={cn(
                  "bg-foreground absolute start-0 block h-0.5 w-4 transition-all duration-100",
                  open ? "top-[0.4rem] -rotate-45" : "top-1"
                )}
              />
              <span
                className={cn(
                  "bg-foreground absolute start-0 block h-0.5 w-4 transition-all duration-100",
                  open ? "top-[0.4rem] rotate-45" : "top-2.5"
                )}
              />
            </div>
            <span className="sr-only">
              {dictionary?.navigation?.toggleMenu || "Toggle Menu"}
            </span>
          </div>
          <span className="flex h-8 items-center text-lg leading-none font-medium">
            {dictionary?.navigation?.menu || "Menu"}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="bg-background/90 no-scrollbar h-(--radix-popper-available-height) w-(--radix-popper-available-width) overflow-y-auto rounded-none border-none p-0 shadow-none backdrop-blur duration-100"
        align="start"
        side="bottom"
        alignOffset={-16}
        sideOffset={14}
      >
        <div className="flex flex-col gap-8 overflow-auto px-6 py-6">
          {/* The platform toolbar — one row, one size. The avatar used to sit
              alone on the far side of a `justify-between`, which read as two
              toolbars rather than one; it is the sixth icon here.

              Every glyph is sized by its own prop rather than by a rule on the
              row: `Button` sizes an unsized child svg itself, from a selector
              specific enough to beat anything a parent says, so a descendant
              override here silently did nothing. The buttons ARE sized from
              here — that much a plain `size-10` wins — at the 40px a thumb
              wants, which is bigger than the 28-32px these icons take in the
              desktop header they were borrowed from. */}
          {showToolbar && (
            <div
              className={cn(
                "flex items-center gap-2 border-b pb-4",
                TOOLBAR_BUTTON
              )}
            >
              <SpotlightSearch
                surface="school-dashboard"
                iconClassName={TOOLBAR_ICON}
                context={{
                  currentRole: role,
                  currentPath: currentPath,
                  schoolId: school?.id,
                }}
              />
              <LanguageSwitcher variant="toggle" iconClassName={TOOLBAR_ICON} />
              <ModeSwitcher iconClassName={TOOLBAR_ICON} />
              {notificationsUrl && dictionary?.notifications && (
                <NotificationBellIconCompact
                  locale={locale as "ar" | "en"}
                  dictionary={dictionary.notifications}
                  iconClassName={TOOLBAR_ICON}
                />
              )}
              {messagesUrl && (
                <MessageMailIcon
                  messagesUrl={messagesUrl}
                  label={dictionary?.platform?.messages || "Messages"}
                  iconClassName={TOOLBAR_ICON}
                />
              )}
              {subdomain && (
                <UserButton
                  variant="platform"
                  subdomain={subdomain}
                  avatarClassName={TOOLBAR_ICON}
                />
              )}
            </div>
          )}

          {/* Main Menu Section */}
          <div className="flex flex-col gap-4">
            <div className="text-muted-foreground text-sm font-medium">
              {dictionary?.navigation?.menu || "Menu"}
            </div>
            <div className="flex flex-col gap-3">
              <MobileLink
                href={homeHref}
                onOpenChange={setOpen}
                locale={locale}
                inDashboard={showToolbar}
              >
                {dictionary?.common?.home || "Home"}
              </MobileLink>
              {items.map((item, index) => (
                <MobileLink
                  key={index}
                  href={item.href}
                  onOpenChange={setOpen}
                  locale={locale}
                  disabled={item.disabled}
                  inDashboard={showToolbar}
                >
                  {item.label}
                </MobileLink>
              ))}
            </div>
          </div>

          {/* Contextual Section (if applicable) */}
          {currentSection && (
            <div className="flex flex-col gap-4">
              <div className="text-muted-foreground text-sm font-medium">
                {currentSection.title}
              </div>
              <div className="flex flex-col gap-3">
                {currentSection.items.map((item) => (
                  <MobileLink
                    key={item.href}
                    href={item.href}
                    onOpenChange={setOpen}
                    locale={locale}
                    disabled={item.disabled}
                    inDashboard={showToolbar}
                  >
                    {item.title}
                  </MobileLink>
                ))}
              </div>
            </div>
          )}

          {/* Marketing Actions (search, github, language, theme, sign in) */}
          {showMarketingActions && (
            <MarketingActionsSection
              dictionary={dictionary}
              onClose={() => setOpen(false)}
            />
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

function MobileLink({
  href,
  onOpenChange,
  className,
  children,
  locale,
  disabled,
  inDashboard,
  ...props
}: LinkProps & {
  onOpenChange?: (open: boolean) => void
  children: React.ReactNode
  className?: string
  locale?: string
  disabled?: boolean
  /** Rendered inside the school dashboard, where every item is a sibling route. */
  inDashboard?: boolean
}) {
  const fullHref = locale ? `/${locale}${href}` : href

  if (disabled) {
    return (
      <span
        className={cn(
          "text-muted-foreground cursor-not-allowed text-2xl font-medium",
          className
        )}
      >
        {children}
      </span>
    )
  }

  // From the school SITE (marketing → dashboard) the link crosses route
  // groups, and a full navigation lets the proxy rewrite run from scratch.
  // Inside the dashboard the same href is a sibling route: the full reload
  // it used to get here was the slowest link in the menu — the whole shell,
  // the dictionary and every chunk again, for the most-tapped item.
  if (!inDashboard && href.toString() === "/dashboard") {
    return (
      <a
        href={fullHref.toString()}
        onClick={() => onOpenChange?.(false)}
        className={cn("text-2xl font-medium", className)}
      >
        {children}
      </a>
    )
  }

  // `Link` navigates on its own; the `router.push` that used to sit in this
  // handler started a second navigation to the same URL on every tap.
  return (
    <Link
      href={fullHref}
      onClick={() => onOpenChange?.(false)}
      className={cn("text-2xl font-medium", className)}
      prefetch={false}
      {...props}
    >
      {children}
    </Link>
  )
}

// Marketing-specific actions section with bigger icons
function MarketingActionsSection({
  dictionary,
  onClose,
}: {
  dictionary?: Dictionary
  onClose: () => void
}) {
  return (
    <div className="flex flex-col gap-4 border-t pt-4">
      <div className="flex items-center gap-3">
        <SpotlightSearch surface="saas-marketing" />

        {/* Language, Theme, User */}
        <LanguageSwitcher variant="toggle" iconClassName="size-5" />
        <ModeSwitcher iconClassName="size-5" />
        <UserButton variant="marketing" />
      </div>
    </div>
  )
}
