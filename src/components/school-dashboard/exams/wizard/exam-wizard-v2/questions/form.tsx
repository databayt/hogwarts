"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
  useTransition,
} from "react"
import { FileQuestion, Wand2 } from "lucide-react"

import { actionErrorMessage } from "@/lib/resolve-action-error"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Skeleton } from "@/components/ui/skeleton"
import { ErrorToast, SuccessToast } from "@/components/atom/toast"
import type { WizardFormRef } from "@/components/form/wizard"
import { useDictionary } from "@/components/internationalization/use-dictionary"

import { getAvailableQuestions, updateSelectedQuestions } from "./actions"
import { autoGenerateExamQuestions } from "./auto-generate"
import { QuickAddQuestion } from "./quick-add"

interface QuestionOption {
  id: string
  questionText: string
  questionType: string
  difficulty: string
  points: number
}

interface QuestionsFormProps {
  generatedExamId: string
  subjectId?: string | null
  initialQuestionIds?: string[]
  onValidChange?: (isValid: boolean) => void
}

const DIFFICULTY_COLORS: Record<string, string> = {
  EASY: "bg-green-100 text-green-800",
  MEDIUM: "bg-yellow-100 text-yellow-800",
  HARD: "bg-red-100 text-red-800",
}

// English fallbacks - dictionary applied at render time via useDictionary
const TYPE_LABELS: Record<string, string> = {
  MULTIPLE_CHOICE: "MCQ",
  TRUE_FALSE: "T/F",
  SHORT_ANSWER: "Short",
  ESSAY: "Essay",
  FILL_BLANK: "Fill",
  MATCHING: "Match",
  ORDERING: "Order",
  MULTI_SELECT: "Multi",
}

export const QuestionsForm = forwardRef<WizardFormRef, QuestionsFormProps>(
  ({ generatedExamId, subjectId, initialQuestionIds, onValidChange }, ref) => {
    const { dictionary } = useDictionary()
    const t = dictionary?.school?.exams?.wizard?.examWizard?.questions
    const typeLabels = t?.types
    const [isPending, startTransition] = useTransition()
    const [questions, setQuestions] = useState<QuestionOption[]>([])
    const [isLoadingQuestions, setIsLoadingQuestions] = useState(true)
    const [selectedIds, setSelectedIds] = useState<Set<string>>(
      new Set(initialQuestionIds || [])
    )
    const [isAutoGenerating, setIsAutoGenerating] = useState(false)

    const handleAutoGenerate = useCallback(() => {
      setIsAutoGenerating(true)
      autoGenerateExamQuestions(generatedExamId)
        .then((result) => {
          if (!result.success || !result.data) {
            // `result.error` is an ACTION_ERRORS code — toasting it raw would
            // show a teacher `QUESTION_BANK_EMPTY`.
            ErrorToast(
              actionErrorMessage(
                result.error,
                dictionary,
                t?.autoGenerateError ?? "Auto-generation failed"
              )
            )
            return
          }
          setSelectedIds(new Set(result.data.selectedQuestionIds))
          const { totalQuestions, totalMarks, distributionMet } = result.data
          const summary = (
            t?.autoGenerateSuccess ??
            "Generated {count} questions ({marks} marks)"
          )
            .replace("{count}", String(totalQuestions))
            .replace("{marks}", String(totalMarks))
          if (distributionMet) {
            SuccessToast(summary)
          } else {
            ErrorToast(
              (
                t?.autoGeneratePartial ??
                "{summary} — bank short on some categories"
              ).replace("{summary}", summary)
            )
          }
        })
        .finally(() => setIsAutoGenerating(false))
    }, [generatedExamId, t, dictionary])

    // Load questions
    useEffect(() => {
      let mounted = true
      getAvailableQuestions(subjectId || undefined).then((result) => {
        if (!mounted) return
        if (result.success && result.data) {
          setQuestions(result.data)
        }
        setIsLoadingQuestions(false)
      })
      return () => {
        mounted = false
      }
    }, [subjectId])

    // Notify parent of validity
    useEffect(() => {
      onValidChange?.(selectedIds.size > 0)
    }, [selectedIds.size, onValidChange])

    const handleAdded = useCallback((q: QuestionOption) => {
      setQuestions((prev) => [q, ...prev])
      setSelectedIds((prev) => new Set(prev).add(q.id))
    }, [])

    const quickAdd = subjectId ? (
      <QuickAddQuestion subjectId={subjectId} onAdded={handleAdded} />
    ) : null

    const handleToggle = useCallback((questionId: string) => {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        if (next.has(questionId)) {
          next.delete(questionId)
        } else {
          next.add(questionId)
        }
        return next
      })
    }, [])

    useImperativeHandle(ref, () => ({
      saveAndNext: () =>
        new Promise<void>((resolve, reject) => {
          if (selectedIds.size === 0) {
            ErrorToast(t?.selectAtLeastOne ?? "Select at least one question")
            reject(new Error("No questions selected"))
            return
          }
          startTransition(async () => {
            try {
              const result = await updateSelectedQuestions(
                generatedExamId,
                Array.from(selectedIds)
              )
              if (!result.success) {
                ErrorToast(result.error || t?.saveError || "Failed to save")
                reject(new Error(result.error))
                return
              }
              resolve()
            } catch (err) {
              const msg =
                err instanceof Error
                  ? err.message
                  : t?.saveError || "Failed to save"
              ErrorToast(msg)
              reject(err)
            }
          })
        }),
    }))

    if (isLoadingQuestions) {
      return (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      )
    }

    if (questions.length === 0) {
      return (
        <div className="space-y-4">
          <div className="flex flex-col items-center justify-center py-8">
            <FileQuestion className="text-muted-foreground mb-4 h-10 w-10" />
            <p className="text-muted-foreground text-center text-sm">
              {t?.empty ??
                "No questions available. Add questions to the Question Bank first."}
            </p>
          </div>
          {quickAdd}
        </div>
      )
    }

    return (
      <div className="space-y-4">
        <div className="text-muted-foreground flex items-center justify-between text-sm">
          <span>
            {t?.selectedCount
              ? t.selectedCount
                  .replace("{selected}", String(selectedIds.size))
                  .replace("{total}", String(questions.length))
              : `${selectedIds.size} of ${questions.length} selected`}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAutoGenerate}
            disabled={isAutoGenerating || isPending}
          >
            <Wand2 className="size-4" />
            {isAutoGenerating
              ? (t?.autoGenerating ?? "Generating…")
              : (t?.autoGenerate ?? "Auto-generate from template")}
          </Button>
        </div>
        {quickAdd}
        <div className="space-y-2">
          {questions.map((q) => (
            <div
              key={q.id}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                selectedIds.has(q.id)
                  ? "border-primary bg-primary/5"
                  : "hover:bg-muted/50"
              } ${isPending ? "pointer-events-none opacity-50" : ""}`}
              onClick={() => handleToggle(q.id)}
            >
              <Checkbox
                checked={selectedIds.has(q.id)}
                onCheckedChange={() => handleToggle(q.id)}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm">{q.questionText}</p>
                <div className="mt-1 flex gap-2">
                  <Badge variant="outline" className="text-xs">
                    {typeLabels?.[q.questionType as keyof typeof typeLabels] ||
                      TYPE_LABELS[q.questionType] ||
                      q.questionType}
                  </Badge>
                  <Badge
                    className={`text-xs ${DIFFICULTY_COLORS[q.difficulty] || ""}`}
                    variant="secondary"
                  >
                    {q.difficulty}
                  </Badge>
                  <span className="text-muted-foreground text-xs">
                    {q.points} {t?.points ?? "pts"}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }
)

QuestionsForm.displayName = "QuestionsForm"
