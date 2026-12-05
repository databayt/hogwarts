// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { auth } from "@/auth"

import { ACTION_ERRORS } from "@/lib/action-errors"
import { getTenantContext } from "@/lib/tenant-context"

import { canManageBilling, isOperatorRole } from "./access"

export type DocAccess =
  | { ok: true }
  | { ok: false; status: 401 | 403; code: string }

/**
 * May the caller read a billing document of `schoolId`? The platform operator
 * may read any; a school's billing admin (canManageBilling) only their own
 * school's — the tenant comes from the host, never from the request.
 */
export async function authorizeBillingDoc(
  schoolId: string
): Promise<DocAccess> {
  const session = await auth()
  if (!session?.user?.id) {
    return { ok: false, status: 401, code: ACTION_ERRORS.NOT_AUTHENTICATED }
  }
  const role = session.user.role
  if (isOperatorRole(role)) return { ok: true }
  if (!canManageBilling(role)) {
    return { ok: false, status: 403, code: ACTION_ERRORS.UNAUTHORIZED }
  }
  const { schoolId: tenantId } = await getTenantContext()
  if (!tenantId || tenantId !== schoolId) {
    // 403, not 404: same answer for "not yours" and "does not exist" is
    // handled by the caller loading the row first; here the row exists.
    return { ok: false, status: 403, code: ACTION_ERRORS.UNAUTHORIZED }
  }
  return { ok: true }
}

export function docError(code: string, status: number): Response {
  return new Response(JSON.stringify({ success: false, errorCode: code }), {
    status,
    headers: { "content-type": "application/json" },
  })
}
