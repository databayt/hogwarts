"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import React, { useRef, useState } from "react"
import { useParams } from "next/navigation"

import { FormHeading, FormLayout } from "@/components/form"
import type { WizardFormRef } from "@/components/form/wizard"
import { WizardStep } from "@/components/form/wizard"
import { useLocale } from "@/components/internationalization/use-locale"

import { getStepLabel } from "../labels"
import { useExamGenerateWizard } from "../use-exam-generate-wizard"
import { ExamForm } from "./form"
import { examWindowEnd } from "./window"

export default function ExamContent() {
  const params = useParams()
  const generatedExamId = params.id as string
  const formRef = useRef<WizardFormRef>(null)
  const { data, isLoading } = useExamGenerateWizard()
  const [isValid, setIsValid] = useState(false)
  const { locale } = useLocale()

  return (
    <WizardStep
      entityId={generatedExamId}
      nextStep={`/exams/generate/add/${generatedExamId}/questions`}
      isValid={isValid}
      formRef={formRef}
      isLoading={isLoading}
    >
      <FormLayout>
        <FormHeading
          title={getStepLabel("exam", "title", locale)}
          description={getStepLabel("exam", "description", locale)}
        />
        <ExamForm
          ref={formRef}
          generatedExamId={generatedExamId}
          fixedSubjectId={data?.templateSubjectId ?? undefined}
          initialData={
            data
              ? {
                  title: data.examTitle,
                  gradeId: data.examGradeId,
                  sectionId: data.examSectionId,
                  subjectId: data.templateSubjectId || data.examSubjectId,
                  examDate: data.examDate,
                  startTime: data.examStartTime,
                  // shown only when the teacher set it; the default window is start + duration
                  endTime:
                    data.examEndTime &&
                    data.examEndTime !==
                      examWindowEnd(data.examStartTime, data.examDuration)
                      ? data.examEndTime
                      : undefined,
                  duration: data.examDuration,
                  totalMarks: data.examTotalMarks,
                  passingMarks: data.examPassingMarks,
                }
              : undefined
          }
          onValidChange={setIsValid}
        />
      </FormLayout>
    </WizardStep>
  )
}
