// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import "server-only"

import { cookies } from "next/headers"

import {
  FIRST_TOUCH_COOKIE,
  mergeAttribution,
  parseFirstTouch,
  type DoorChannel,
  type DoorStage,
} from "./pure"
import { writeLeadOnce } from "./store"

/**
 * Record a lead from inside a server action or route handler, using the
 * first-touch cookie for the door and the utm tags. The cookie holds door and
 * utm only. Never throws, never blocks the caller's success path on failure.
 */
export async function recordLead(args: {
  channel: DoorChannel
  /** The surface recording it, e.g. "site-contact". Used when there is no first touch. */
  door?: string
  page?: string
  prospectId?: string
  leadId?: string
  schoolId?: string
  companyId?: string
  stage?: DoorStage
}): Promise<string | null> {
  try {
    let first = null
    try {
      first = parseFirstTouch((await cookies()).get(FIRST_TOUCH_COOKIE)?.value)
    } catch {
      // No request scope (a script, a test): record with the explicit door.
    }
    const a = mergeAttribution({ first, door: args.door, page: args.page })
    return await writeLeadOnce({
      kind: "lead",
      channel: args.channel,
      door: a.door,
      source: a.source,
      medium: a.medium,
      campaign: a.campaign,
      page: a.page,
      prospectId: args.prospectId,
      leadId: args.leadId,
      schoolId: args.schoolId,
      companyId: args.companyId,
      stage: args.stage,
    })
  } catch (err) {
    console.error("[doors] recordLead failed", err)
    return null
  }
}
