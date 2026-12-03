// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * GET /api/payment/[paymentId]/proof — the transfer receipt a payer uploaded
 * (Bankak / Cashi slip), served through a short-lived signed S3 link.
 *
 * The stored `depositSlipUrl` is a CDN-shaped URL whose object lives in the
 * upload bucket, which the CDN no longer fronts (403). A bank slip is private
 * money data anyway, so it is never read through the public CDN: this route
 * checks who is asking and redirects to a 5-minute signed GET.
 *
 * Auth: finance staff of the school, the student tied to the payment, or a
 * guardian of that student. Anyone else gets 403 (not 404) so payment ids
 * can't be probed.
 */

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"

import { ACTION_ERRORS } from "@/lib/action-errors"
import { db } from "@/lib/db"
import { getSignedReadUrl } from "@/lib/s3"
import { getTenantContext } from "@/lib/tenant-context"
import { checkCurrentUserPermission } from "@/components/school-dashboard/finance/lib/permissions"

const PROOF_TTL_SECONDS = 300

function jsonError(error: string, status: number) {
  return NextResponse.json({ success: false, error }, { status })
}

/** The object key behind a stored proof URL (CDN- or S3-shaped). */
export function proofKeyFromUrl(url: string): string | null {
  try {
    const key = decodeURIComponent(new URL(url).pathname.replace(/^\/+/, ""))
    return key.startsWith("payment-proof/") ? key : null
  } catch {
    return null
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ paymentId: string }> }
) {
  const { paymentId } = await params

  const session = await auth()
  if (!session?.user?.id) {
    return jsonError(ACTION_ERRORS.NOT_AUTHENTICATED, 401)
  }

  const { schoolId } = await getTenantContext()
  if (!schoolId) {
    return jsonError(ACTION_ERRORS.MISSING_SCHOOL, 400)
  }

  const payment = await db.payment.findFirst({
    where: { id: paymentId, schoolId },
    select: {
      depositSlipUrl: true,
      student: {
        select: {
          userId: true,
          studentGuardians: {
            select: { guardian: { select: { userId: true } } },
          },
        },
      },
    },
  })
  if (!payment) {
    return jsonError(ACTION_ERRORS.NOT_FOUND, 404)
  }

  const isFinanceStaff = await checkCurrentUserPermission(
    schoolId,
    "fees",
    "view"
  )
  if (!isFinanceStaff) {
    const isOwnStudent = payment.student?.userId === session.user.id
    const isGuardian = payment.student?.studentGuardians.some(
      (sg) => sg.guardian.userId === session.user.id
    )
    if (!isOwnStudent && !isGuardian) {
      return jsonError(ACTION_ERRORS.UNAUTHORIZED, 403)
    }
  }

  const key = payment.depositSlipUrl
    ? proofKeyFromUrl(payment.depositSlipUrl)
    : null
  if (!key) {
    return jsonError(ACTION_ERRORS.NOT_FOUND, 404)
  }

  const signed = await getSignedReadUrl(key, PROOF_TTL_SECONDS, {
    inline: true,
  })
  if (!signed) {
    return jsonError("PROOF_UNAVAILABLE", 503)
  }

  const res = NextResponse.redirect(signed, 302)
  res.headers.set("Cache-Control", "private, no-store")
  return res
}
