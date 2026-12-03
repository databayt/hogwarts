// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { auth } from "@/auth"
import type { UserRole } from "@prisma/client"

import { getTenantContext } from "@/lib/tenant-context"

import type { MagazineViewer } from "./types"

/**
 * The web viewer: identity from the NextAuth session, school from the tenant.
 * A signed-in member of ANOTHER school (a stale session on this subdomain) is
 * not a viewer here; a DEVELOPER is the platform role and may enter any school.
 * Not a server-action module: the result never crosses the wire from a client.
 */
export async function getWebViewer(): Promise<MagazineViewer | null> {
  const [session, tenant] = await Promise.all([auth(), getTenantContext()])
  const user = session?.user
  if (!user?.id || !tenant.schoolId) return null
  const role = user.role as UserRole | undefined
  if (!role) return null
  if (role !== "DEVELOPER" && user.schoolId !== tenant.schoolId) return null
  return { userId: user.id, schoolId: tenant.schoolId, role }
}
