"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"

import { parseEnabledModules } from "@/lib/enabled-modules"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { useCurrentRole } from "@/components/auth/use-current-role"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { useLocale } from "@/components/internationalization/use-locale"
import { SchoolContext } from "@/components/school-dashboard/context/school-context"
import type { School } from "@/components/school-marketing/types"
import { platformNav } from "@/components/template/platform-sidebar/config"
import type { Role } from "@/components/template/platform-sidebar/config"
import { Icons } from "@/components/template/platform-sidebar/icons"

interface PlatformSidebarProps extends React.ComponentProps<typeof Sidebar> {
  school?: School
  lang?: string
  serverRole?: string
}

// Prefetch on intent, not on sight: every sidebar link used to prefetch its
// route the moment it scrolled into view (the default) — a burst of RSC
// requests on every dashboard open. Hover / touch / focus is the signal that
// the prefetch is worth it (same rule as the header's mail icon).
function IntentLink({
  onMouseEnter,
  onTouchStart,
  onFocus,
  ...props
}: Omit<React.ComponentProps<typeof Link>, "prefetch">) {
  const [intent, setIntent] = React.useState(false)
  return (
    <Link
      {...props}
      prefetch={intent ? null : false}
      onMouseEnter={(e) => {
        setIntent(true)
        onMouseEnter?.(e)
      }}
      onTouchStart={(e) => {
        setIntent(true)
        onTouchStart?.(e)
      }}
      onFocus={(e) => {
        setIntent(true)
        onFocus?.(e)
      }}
    />
  )
}

export default function PlatformSidebar({
  school,
  lang,
  serverRole,
  ...props
}: PlatformSidebarProps = {}) {
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()
  const clientRole = useCurrentRole()
  const currentRole =
    ((clientRole ?? serverRole) as unknown as Role | undefined) ?? undefined
  const { dictionary } = useDictionary()
  const { locale } = useLocale()
  // The provider's copy carries the modules config's optimistic changes, so
  // the sidebar follows a click there without waiting for the save.
  const liveSchool = React.useContext(SchoolContext)?.school ?? school
  const enabled = parseEnabledModules(liveSchool?.enabledModules)

  // Use school name if available, otherwise use a default
  const schoolName = school?.name || "Your School"

  const handleLinkClick = React.useCallback(() => {
    setOpenMobile(false)
  }, [setOpenMobile])

  return (
    <Sidebar {...props} className="top-16 w-56 px-2" collapsible="offcanvas">
      {/* <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild>
              <Link href="/lab" className="flex items-center" onClick={handleLinkClick}>
                <div className="flex flex-col leading-none">
                  <span className="font-medium text-foreground -ms-1">{schoolName}</span>
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader> */}
      <SidebarContent className="border-0 bg-transparent">
        <SidebarGroup className="p-2 pb-16">
          <SidebarMenu className="list-none space-y-1">
            {platformNav
              .filter((item) => {
                if (!currentRole || !item.roles.includes(currentRole))
                  return false
                // Module visibility: alwaysVisible items always show;
                // if school has enabledModules configured, only show listed ones
                if (item.alwaysVisible) return true
                if (!enabled) return true // null = all visible
                return enabled.includes(item.key)
              })
              .map((item) => {
                // Prepend locale to href to preserve language when navigating
                const localizedHref = `/${locale}${item.href}`
                const isActive =
                  pathname === localizedHref ||
                  pathname?.startsWith(localizedHref + "/")
                // Get translated title from dictionary if available
                const sidebarDict = dictionary?.platform?.sidebar as
                  | Record<string, string>
                  | undefined
                const translatedTitle = sidebarDict?.[item.title] || item.title

                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={isActive} size="sm">
                      <IntentLink
                        href={localizedHref}
                        className="muted"
                        onClick={handleLinkClick}
                      >
                        <span className="inline-flex size-4 items-center justify-center">
                          {(() => {
                            const Icon = Icons[item.icon]
                            if (item.className) {
                              return Icon ? (
                                <Icon className={item.className} />
                              ) : null
                            }
                            return Icon ? <Icon className="h-4 w-4" /> : null
                          })()}
                        </span>
                        {translatedTitle}
                      </IntentLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  )
}
