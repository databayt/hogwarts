"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * Add a question without leaving the exam wizard. A teacher whose bank is
 * empty used to hit "add questions to the Question Bank first" with no way
 * forward; on a phone, leaving the wizard lost her place. Multiple choice and
 * true/false only — the two types the online player grades the moment a
 * student submits.
 */
import React, { useState, useTransition } from "react"
import { Plus, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Textarea } from "@/components/ui/textarea"
import { ErrorToast, SuccessToast } from "@/components/atom/toast"
import { useLocale } from "@/components/internationalization/use-locale"

import { createQuestion } from "../../../qbank/actions"

type Kind = "MULTIPLE_CHOICE" | "TRUE_FALSE"

const L = {
  ar: {
    add: "أضف سؤالاً",
    mcq: "اختيار من متعدد",
    tf: "صح أو خطأ",
    question: "نص السؤال",
    option: "الخيار",
    addOption: "خيار آخر",
    correct: "اختاري الإجابة الصحيحة",
    trueL: "صح",
    falseL: "خطأ",
    points: "الدرجة",
    save: "احفظ السؤال",
    cancel: "إلغاء",
    saved: "أُضيف السؤال واختير للامتحان",
    short: "اكتب السؤال (١٠ أحرف على الأقل)",
    needOptions: "اكتب خيارين على الأقل واختر الصحيح",
  },
  en: {
    add: "Add a question",
    mcq: "Multiple choice",
    tf: "True / false",
    question: "Question",
    option: "Option",
    addOption: "Another option",
    correct: "Mark the correct answer",
    trueL: "True",
    falseL: "False",
    points: "Points",
    save: "Save question",
    cancel: "Cancel",
    saved: "Question added and selected for the exam",
    short: "Write the question (at least 10 characters)",
    needOptions: "Write at least two options and mark the correct one",
  },
}

export function QuickAddQuestion({
  subjectId,
  onAdded,
}: {
  subjectId: string
  onAdded: (q: {
    id: string
    questionText: string
    questionType: string
    difficulty: string
    points: number
  }) => void
}) {
  const { locale } = useLocale()
  const t = L[locale === "en" ? "en" : "ar"]
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<Kind>("MULTIPLE_CHOICE")
  const [text, setText] = useState("")
  const [options, setOptions] = useState<string[]>(["", "", ""])
  const [correct, setCorrect] = useState<string>("")
  const [points, setPoints] = useState("1")
  const [isPending, startTransition] = useTransition()

  const reset = () => {
    setText("")
    setOptions(["", "", ""])
    setCorrect("")
    setPoints("1")
  }

  const save = () => {
    const questionText = text.trim()
    if (questionText.length < 10) return ErrorToast(t.short)
    const opts =
      kind === "TRUE_FALSE"
        ? [
            // stored as "True"/"False", True first: the grader and the answer
            // key read these exact words; the player translates them on screen
            { text: "True", isCorrect: correct === "true" },
            { text: "False", isCorrect: correct === "false" },
          ]
        : options
            .map((o, i) => ({
              text: o.trim(),
              isCorrect: correct === String(i),
            }))
            .filter((o) => o.text)
    if (opts.length < 2 || !opts.some((o) => o.isCorrect)) {
      return ErrorToast(t.needOptions)
    }
    const fd = new FormData()
    fd.set("subjectId", subjectId)
    fd.set("questionText", questionText)
    fd.set("questionType", kind)
    fd.set("difficulty", "MEDIUM")
    fd.set("bloomLevel", "REMEMBER")
    fd.set("points", String(Number(points) > 0 ? Number(points) : 1))
    fd.set("tags", "[]")
    fd.set("options", JSON.stringify(opts))
    startTransition(async () => {
      const r = await createQuestion(fd)
      if (!r.success || !r.data) {
        ErrorToast(("error" in r && r.error) || "Failed to save")
        return
      }
      onAdded({
        id: r.data.id,
        questionText,
        questionType: kind,
        difficulty: "MEDIUM",
        points: Number(fd.get("points")),
      })
      SuccessToast(t.saved)
      reset()
    })
  }

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        className="w-full"
        onClick={() => setOpen(true)}
      >
        <Plus className="size-4" />
        {t.add}
      </Button>
    )
  }

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="grid grid-cols-2 gap-2">
        {(["MULTIPLE_CHOICE", "TRUE_FALSE"] as const).map((k) => (
          <Button
            key={k}
            type="button"
            size="sm"
            variant={kind === k ? "default" : "outline"}
            onClick={() => {
              setKind(k)
              setCorrect("")
            }}
          >
            {k === "MULTIPLE_CHOICE" ? t.mcq : t.tf}
          </Button>
        ))}
      </div>

      <div className="space-y-2">
        <Label htmlFor="qa-text">{t.question}</Label>
        <Textarea
          id="qa-text"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </div>

      <div className="space-y-2">
        <Label>{t.correct}</Label>
        <RadioGroup value={correct} onValueChange={setCorrect}>
          {kind === "TRUE_FALSE" ? (
            (["true", "false"] as const).map((v) => (
              <label key={v} className="flex items-center gap-3">
                <RadioGroupItem value={v} />
                <span className="text-sm">
                  {v === "true" ? t.trueL : t.falseL}
                </span>
              </label>
            ))
          ) : (
            <>
              {options.map((o, i) => (
                <div key={i} className="flex items-center gap-2">
                  <RadioGroupItem
                    value={String(i)}
                    aria-label={`${t.option} ${i + 1}`}
                  />
                  <Input
                    value={o}
                    placeholder={`${t.option} ${i + 1}`}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((p, j) => (j === i ? e.target.value : p))
                      )
                    }
                  />
                  {options.length > 2 && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={t.cancel}
                      onClick={() => {
                        setOptions((prev) => prev.filter((_, j) => j !== i))
                        setCorrect("")
                      }}
                    >
                      <X className="size-4" />
                    </Button>
                  )}
                </div>
              ))}
              {options.length < 6 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setOptions((prev) => [...prev, ""])}
                >
                  <Plus className="size-4" />
                  {t.addOption}
                </Button>
              )}
            </>
          )}
        </RadioGroup>
      </div>

      <div className="flex items-end gap-2">
        <div className="w-24 space-y-2">
          <Label htmlFor="qa-points">{t.points}</Label>
          <Input
            id="qa-points"
            type="number"
            inputMode="decimal"
            min={0.5}
            max={100}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
          />
        </div>
        <Button
          type="button"
          className="flex-1"
          disabled={isPending}
          onClick={save}
        >
          {t.save}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={isPending}
          onClick={() => setOpen(false)}
        >
          {t.cancel}
        </Button>
      </div>
    </div>
  )
}
