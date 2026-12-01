// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { db } from "@/lib/db"
import { audienceLabel, studentAudienceWhere } from "@/lib/teaching-audience"
import {
  getStudentScopes,
  STUDENT_SCOPE_SELECT,
  toStudentScope,
  type StudentScope,
} from "@/lib/teaching-scope"

import type { AttachmentLink } from "./assignment-attachments"
import { buildAttachmentLinks } from "./attachment-links"
import { safeTypeFilter } from "./list-core"
import {
  ownSubmissionSelect,
  toOwnSubmission,
  type StudentSubmission,
} from "./submit-core"

export interface MyAssignment {
  id: string
  title: string
  description: string | null
  instructions: string | null
  /** Teacher-attached files, stored URLs (mobile re-signs these). */
  attachments: string[]
  /** The same, signed and ready to render. */
  attachmentLinks: AttachmentLink[]
  type: string
  status: string
  totalPoints: number
  dueDate: Date
  /** Who it's for: the section, or the whole grade. */
  className: string
  subjectName: string | null
  submission: StudentSubmission | null
}

/**
 * The signed-in student's assignments: every non-draft assignment set for
 * their section or their whole grade, with their own submission (if any) alongside. Plain module
 * — takes a `userId`, so never re-export it from a `"use server"` file.
 */
export async function getMyAssignments(
  userId: string,
  schoolId: string,
  filter: AssignmentListFilter = {}
): Promise<MyAssignment[]> {
  // One read: the student's id plus the section/grade the audience filter
  // needs (what getStudentScopes would read again from the same row).
  const student = await db.student.findFirst({
    where: { userId, schoolId },
    select: STUDENT_SCOPE_SELECT,
  })
  if (!student) return []
  return loadAssignments(
    schoolId,
    student.id,
    [toStudentScope(student)],
    filter
  )
}

/**
 * The same list for a known student — what a guardian (or the mobile app on a
 * guardian's behalf) sees for one child. Callers own the access check.
 */
export async function getAssignmentsForStudent(
  schoolId: string,
  studentId: string
): Promise<MyAssignment[]> {
  const scopes = await getStudentScopes(schoolId, [studentId])
  return loadAssignments(schoolId, studentId, scopes)
}

/** The `title` / `type` URL params the list page shares with the staff table. */
export interface AssignmentListFilter {
  title?: string
  type?: string
}

async function loadAssignments(
  schoolId: string,
  studentId: string,
  scopes: StudentScope[],
  filter: AssignmentListFilter = {}
): Promise<MyAssignment[]> {
  if (scopes.length === 0) return []

  const title = filter.title?.trim()
  const type = safeTypeFilter(filter.type)

  const rows = await db.schoolAssignment.findMany({
    where: {
      schoolId,
      ...studentAudienceWhere(scopes),
      status: { not: "DRAFT" },
      wizardStep: null,
      ...(title
        ? { title: { contains: title, mode: "insensitive" as const } }
        : {}),
      ...(type ? { type } : {}),
    },
    orderBy: [{ dueDate: "desc" }],
    take: 100,
    select: {
      id: true,
      title: true,
      description: true,
      instructions: true,
      attachments: true,
      type: true,
      status: true,
      totalPoints: true,
      dueDate: true,
      section: { select: { name: true } },
      grade: { select: { name: true } },
      subject: { select: { name: true } },
      submissions: {
        where: { studentId },
        select: ownSubmissionSelect,
        take: 1,
      },
    },
  })

  return Promise.all(
    rows.map(async (r) => {
      const s = r.submissions[0]
      return {
        id: r.id,
        title: r.title,
        description: r.description,
        instructions: r.instructions,
        attachments: r.attachments,
        attachmentLinks: await buildAttachmentLinks(r.attachments),
        type: r.type,
        status: r.status,
        totalPoints: Number(r.totalPoints),
        dueDate: r.dueDate,
        className: audienceLabel(r),
        subjectName: r.subject?.name ?? null,
        submission: s ? toOwnSubmission(s) : null,
      }
    })
  )
}
