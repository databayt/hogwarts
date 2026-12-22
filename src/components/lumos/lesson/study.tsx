// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { BookOpen, FileText, Headphones, Video } from "lucide-react"

import type {
  LessonStudy,
  StudyMaterial,
} from "@/components/lumos/lib/lesson-study"

const ICONS: Record<StudyMaterial["kind"], typeof Video> = {
  video: Video,
  audio: Headphones,
  article: FileText,
  book: BookOpen,
}

/** The lesson's summary, homework and approved free links, in the book's language. */
export function LessonStudySection({
  study,
  dictionary,
}: {
  study: LessonStudy
  dictionary: Record<string, unknown>
}) {
  const d = (dictionary as Record<string, any>)?.lesson
  const dir = study.lang === "ar" ? "rtl" : "ltr"
  const content = { dir, lang: study.lang } as const

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{d?.summary || "Summary"}</h2>
        <div {...content} className="max-w-prose space-y-3 leading-relaxed">
          {study.summary.map((b, i) =>
            b.kind === "list" ? (
              <ul key={i} className="list-disc space-y-1 ps-5">
                {b.items.map((item, n) => (
                  <li key={n}>{item}</li>
                ))}
              </ul>
            ) : b.kind === "table" ? (
              <div key={i} className="overflow-x-auto">
                <table className="w-full text-sm">
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r} className="border-b">
                        {row.map((cell, c) =>
                          r === 0 ? (
                            <th key={c} className="p-2 text-start">
                              {cell}
                            </th>
                          ) : (
                            <td key={c} className="p-2">
                              {cell}
                            </td>
                          )
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : b.kind === "heading" ? (
              <h3 key={i} className="font-medium">
                {b.text}
              </h3>
            ) : b.kind === "paragraph" ? (
              <p key={i}>{b.text}</p>
            ) : null
          )}
        </div>
      </section>

      {study.assignments.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{d?.homework || "Homework"}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {study.assignments.map((a) => (
              <article
                key={a.id}
                {...content}
                className="space-y-2 rounded-lg border p-4"
              >
                <h3 className="font-medium">{a.title}</h3>
                <p className="text-muted-foreground text-sm">
                  {a.instructions}
                </p>
                <ol className="list-decimal space-y-1 ps-5 text-sm">
                  {a.tasks.map((task, n) => (
                    <li key={n}>{task}</li>
                  ))}
                </ol>
              </article>
            ))}
          </div>
        </section>
      )}

      {study.materials.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">
            {d?.learnMore || "Learn more"}
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {study.materials.map((m) => {
              const Icon = ICONS[m.kind]
              return (
                <li key={m.id}>
                  <a
                    href={m.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:bg-muted flex h-full items-start gap-3 rounded-lg border p-3"
                  >
                    <Icon
                      aria-hidden="true"
                      className="text-muted-foreground mt-0.5 size-4 shrink-0"
                    />
                    <span className="min-w-0 space-y-1">
                      <bdi lang={m.lang} className="block text-sm font-medium">
                        {m.title}
                      </bdi>
                      <span className="text-muted-foreground block text-xs">
                        <bdi>{m.source}</bdi>
                      </span>
                      <span
                        {...content}
                        className="text-muted-foreground block text-xs"
                      >
                        {m.why}
                      </span>
                    </span>
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
