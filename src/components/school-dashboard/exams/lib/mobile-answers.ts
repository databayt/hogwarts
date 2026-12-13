// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { isTrueSelection } from "./true-false"

type Option = { text?: unknown; isCorrect?: unknown }
export type MobileQuestion = {
  id: string
  questionType: string
  options: unknown
  points: number
}
export type MobileAnswer = { question_id: string; answer: string | string[] }

const optionsOf = (raw: unknown): Option[] =>
  Array.isArray(raw)
    ? raw.map((o) => (o && typeof o === "object" ? (o as Option) : {}))
    : []

/**
 * The Android app sends a choice as the option's TEXT (and true/false as
 * "True"/"true"); the web player and the graders store the option's INDEX
 * ("0", "1", …) and "true"/"false". Convert, so the teacher's auto-mark
 * grades app students the same as web students.
 */
export function normalizeMobileAnswer(
  q: MobileQuestion | undefined,
  a: MobileAnswer
): { questionId: string; answerText: string; selectedOptionIds: string[] } {
  const picked = (Array.isArray(a.answer) ? a.answer : [a.answer]).map((v) =>
    String(v ?? "")
  )
  const answerText = picked.join(",")
  if (!q) return { questionId: a.question_id, answerText, selectedOptionIds: picked }
  if (q.questionType === "TRUE_FALSE") {
    const opts = optionsOf(q.options)
    const v = picked[0] ?? ""
    const isTrue =
      isTrueSelection(v) ||
      (opts.length > 0 && String(opts[0]?.text ?? "") === v)
    return {
      questionId: q.id,
      answerText,
      selectedOptionIds: v ? [isTrue ? "true" : "false"] : [],
    }
  }
  if (q.questionType === "MULTIPLE_CHOICE" || q.questionType === "MULTI_SELECT") {
    const texts = optionsOf(q.options).map((o) => String(o.text ?? ""))
    const ids = picked
      .map((v) => {
        const byText = texts.indexOf(v)
        if (byText >= 0) return String(byText)
        return /^\d+$/.test(v) && Number(v) < texts.length ? v : null
      })
      .filter((v): v is string => v !== null)
    return { questionId: q.id, answerText, selectedOptionIds: ids }
  }
  return { questionId: q.id, answerText, selectedOptionIds: picked }
}

/** Points earned on an objective question from a normalized answer; null when not objective. */
export function objectivePoints(
  q: MobileQuestion,
  selected: string[]
): number | null {
  const opts = optionsOf(q.options)
  if (q.questionType === "TRUE_FALSE") {
    const correct = opts.find((o) => o.isCorrect === true)
    if (!correct || !selected[0]) return correct ? 0 : null
    const answerIsTrue = String(correct.text) === "True" || opts.indexOf(correct) === 0
    return isTrueSelection(selected[0]) === answerIsTrue ? q.points : 0
  }
  if (q.questionType === "MULTIPLE_CHOICE" || q.questionType === "MULTI_SELECT") {
    const correct = opts
      .map((o, i) => (o.isCorrect === true ? String(i) : null))
      .filter((v): v is string => v !== null)
    if (correct.length === 0) return null
    const same =
      correct.length === selected.length && correct.every((c) => selected.includes(c))
    return same ? q.points : 0
  }
  return null
}
