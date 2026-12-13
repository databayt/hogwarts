// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { NextRequest, NextResponse } from "next/server"

import { db } from "@/lib/db"
import {
  normalizeMobileAnswer,
  objectivePoints,
  type MobileAnswer,
  type MobileQuestion,
} from "@/components/school-dashboard/exams/lib/mobile-answers"
import { persistAndSubmit } from "@/components/school-dashboard/exams/take/finalize-session"

import { authenticate, isAuthError } from "../../../lib/authenticate"

/**
 * POST /api/mobile/exams/:examId/answers — submit exam answers
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticate(request)
    if (isAuthError(auth)) return auth

    if (auth.role !== "STUDENT") {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const { id: examId } = await params
    const body = await request.json()
    const { session_id, answers } = body

    if (!session_id || !answers || !Array.isArray(answers)) {
      return NextResponse.json(
        { error: "session_id and answers array required" },
        { status: 400 }
      )
    }

    // Find the student record
    const student = await db.student.findFirst({
      where: { userId: auth.userId, schoolId: auth.schoolId },
      select: { id: true },
    })

    if (!student) {
      return NextResponse.json({ error: "Student not found" }, { status: 404 })
    }

    // Verify session belongs to the student and is active
    const session = await db.examSession.findFirst({
      where: {
        id: session_id,
        examId,
        studentId: student.id,
        schoolId: auth.schoolId,
      },
    })

    if (!session) {
      return NextResponse.json({ error: "Session not found" }, { status: 404 })
    }

    if (session.status === "SUBMITTED") {
      return NextResponse.json(
        { error: "Exam already submitted" },
        { status: 400 }
      )
    }

    // The paper, with each question's points and options (never sent to the app).
    const generatedExam = await db.generatedExam.findFirst({
      where: { examId, schoolId: auth.schoolId },
      select: {
        questions: {
          select: {
            points: true,
            question: {
              select: {
                id: true,
                questionType: true,
                options: true,
                points: true,
              },
            },
          },
        },
      },
    })
    const questionMap = new Map<string, MobileQuestion>(
      (generatedExam?.questions || []).map((q) => [
        q.question.id,
        {
          id: q.question.id,
          questionType: q.question.questionType,
          options: q.question.options,
          points: Number(q.points) || Number(q.question.points) || 1,
        },
      ])
    )

    // Same answer shape as the web player (option index, "true"/"false"), so
    // the teacher's auto-mark grades app students exactly like web students.
    const normalized = (answers as MobileAnswer[])
      .filter((a) => a && typeof a.question_id === "string")
      .map((a) => normalizeMobileAnswer(questionMap.get(a.question_id), a))

    let autoGradedScore = 0
    let objectiveTotal = 0
    for (const a of normalized) {
      const q = questionMap.get(a.questionId)
      const pts = q ? objectivePoints(q, a.selectedOptionIds) : null
      if (pts !== null) autoGradedScore += pts
    }
    for (const q of questionMap.values()) {
      if (objectivePoints(q, []) !== null) objectiveTotal += q.points
    }

    // The web's own submit: status-guarded on IN_PROGRESS, one transaction.
    // Instant publish needs the web session (finalizeStudentExam reads auth()),
    // so app attempts are published by the teacher's "Auto-mark & publish".
    const { submitted } = await persistAndSubmit({
      schoolId: auth.schoolId,
      examId,
      sessionId: session_id,
      studentId: student.id,
      answers: normalized,
      instantGrade: false,
    })
    if (!submitted) {
      return NextResponse.json(
        { error: "Exam session is not in progress" },
        { status: 400 }
      )
    }

    return NextResponse.json({
      submitted: true,
      auto_graded_score: autoGradedScore,
      objective_total: objectiveTotal,
      total_questions: questionMap.size,
      answered_count: normalized.length,
    })
  } catch (error) {
    console.error("Mobile exam answers error:", error)
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    )
  }
}
