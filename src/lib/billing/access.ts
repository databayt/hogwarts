// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Who may manage a school's platform billing. Read-only billing views are open
 * to any authenticated tenant user; anything that mutates or exposes the
 * contract documents is admin/finance only. Kept here (not in a "use server"
 * file, which may only export async functions) so actions and PDF routes share
 * one rule.
 */
export const BILLING_MANAGER_ROLES = ["ADMIN", "ACCOUNTANT", "DEVELOPER"]

export function canManageBilling(role?: string | null): boolean {
  return typeof role === "string" && BILLING_MANAGER_ROLES.includes(role)
}

/** The platform operator: DEVELOPER, same gate as requireOperator(). */
export function isOperatorRole(role?: string | null): boolean {
  return role === "DEVELOPER"
}
