import { describe, expect, it } from "vitest"

import {
  normalizeMobileAnswer,
  objectivePoints,
} from "@/components/school-dashboard/exams/lib/mobile-answers"

const mcq = {
  id: "q1",
  questionType: "MULTIPLE_CHOICE",
  points: 2,
  options: [
    { text: "الخرطوم", isCorrect: true },
    { text: "كسلا", isCorrect: false },
  ],
}
const tf = {
  id: "q2",
  questionType: "TRUE_FALSE",
  points: 1,
  options: [
    { text: "True", isCorrect: false },
    { text: "False", isCorrect: true },
  ],
}

describe("normalizeMobileAnswer", () => {
  it("turns the app's option text into the option index", () => {
    expect(normalizeMobileAnswer(mcq, { question_id: "q1", answer: "كسلا" }).selectedOptionIds).toEqual(["1"])
  })
  it("turns True/False text into the web's true/false", () => {
    expect(normalizeMobileAnswer(tf, { question_id: "q2", answer: "True" }).selectedOptionIds).toEqual(["true"])
    expect(normalizeMobileAnswer(tf, { question_id: "q2", answer: "False" }).selectedOptionIds).toEqual(["false"])
    expect(normalizeMobileAnswer(tf, { question_id: "q2", answer: "false" }).selectedOptionIds).toEqual(["false"])
  })
})

describe("objectivePoints", () => {
  it("scores multiple choice by index with the question's points", () => {
    expect(objectivePoints(mcq, ["0"])).toBe(2)
    expect(objectivePoints(mcq, ["1"])).toBe(0)
  })
  it("scores true/false", () => {
    expect(objectivePoints(tf, ["false"])).toBe(1)
    expect(objectivePoints(tf, ["true"])).toBe(0)
  })
})
