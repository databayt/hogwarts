// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest, NextResponse } from "next/server"

import * as core from "@/components/school-dashboard/magazine/core"
import type {
  CoreResult,
  MagazineViewer,
} from "@/components/school-dashboard/magazine/types"

import { viewerRole } from "../announcements/viewer"
import { authenticate, isAuthError } from "../lib/authenticate"

export { core }

const STATUS = {
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_ERROR: 400,
  QUOTA_EXCEEDED: 413,
  UNKNOWN: 500,
} as const

/**
 * The one wrapper every magazine route goes through: bearer auth, the viewer
 * (identity and school from the TOKEN, never the body or a header), and the
 * core result mapped to a status. JSON is camelCase.
 */
export async function magazineRoute<T>(
  request: NextRequest,
  run: (viewer: MagazineViewer) => Promise<CoreResult<T>>
): Promise<NextResponse> {
  try {
    const auth = await authenticate(request)
    if (isAuthError(auth)) return auth
    const viewer: MagazineViewer = {
      userId: auth.userId,
      schoolId: auth.schoolId,
      role: viewerRole(auth),
    }
    const result = await run(viewer)
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: STATUS[result.error] }
      )
    }
    return NextResponse.json(result.data)
  } catch (error) {
    console.error("Mobile magazine error:", error)
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    )
  }
}

export async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return null
  }
}
