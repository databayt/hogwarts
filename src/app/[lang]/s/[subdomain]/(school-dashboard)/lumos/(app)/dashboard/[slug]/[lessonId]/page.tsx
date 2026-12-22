// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { auth } from "@/auth"

import { getTenantContext } from "@/lib/tenant-context"
import type { Locale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { LumosLessonContent } from "@/components/lumos/dashboard/lesson/content"
import { getLessonContent } from "@/components/lumos/data/catalog/get-lesson-content"
import { getLessonStudy } from "@/components/lumos/data/catalog/get-lesson-study"
import { getLessonWithProgress } from "@/components/lumos/data/catalog/get-lesson-with-progress"
import { getSubjectDisplayName } from "@/components/lumos/data/catalog/subject-title"
import { LessonStudySection } from "@/components/lumos/lesson/study"
import { BreadcrumbTitle } from "@/components/saas-dashboard/breadcrumb-title"
import { LessonLiveStrip } from "@/components/school-dashboard/live/lesson-live-strip"

interface Props {
  params: Promise<{
    lang: Locale
    subdomain: string
    slug: string
    lessonId: string
  }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lessonId } = await params
  try {
    const lesson = await getLessonWithProgress(lessonId)
    return {
      title: lesson?.title || "Lesson",
      description: lesson?.description || "Course lesson content",
    }
  } catch {
    return { title: "Lesson", description: "Course lesson content" }
  }
}

export default async function LumosLessonPage({ params }: Props) {
  const { lang, subdomain, slug, lessonId } = await params
  const dictionary = await getDictionary(lang)
  const { schoolId } = await getTenantContext()
  const session = await auth()

  if (!session?.user) {
    redirect(`/${lang}/auth/login`)
  }

  const [lesson, lessonContent] = await Promise.all([
    getLessonWithProgress(lessonId),
    getLessonContent(lessonId),
  ])

  if (!lesson) {
    notFound()
  }

  // The `[slug]` crumb between "Courses" and this lesson is a catalog slug
  // (`sd-g10-literature`) — show the subject's own name in the viewer's
  // language instead.
  const [subjectTitle, study] = await Promise.all([
    getSubjectDisplayName(
      lesson.chapter.course.id,
      lesson.chapter.course.title,
      schoolId,
      lang
    ),
    getLessonStudy(lesson),
  ])

  return (
    <>
      <BreadcrumbTitle
        title={lesson.title}
        segments={{ [slug]: subjectTitle }}
      />
      {/* "This lesson is being taught live now" — the catalog → conference
          back-link. Renders nothing when no session references this lesson
          today, so the page pays one indexed query and no layout shift. */}
      <LessonLiveStrip
        schoolId={schoolId}
        catalogLessonId={lessonId}
        lang={lang}
        labels={{
          liveNow:
            dictionary.school?.liveClasses?.landing?.now?.liveTitle ??
            "Live now",
          upcoming:
            dictionary.school?.liveClasses?.landing?.now?.upcomingTitle ??
            "Upcoming",
          join:
            dictionary.school?.liveClasses?.landing?.now?.joinNow ?? "Join now",
          open: dictionary.school?.liveClasses?.landing?.now?.open ?? "Open",
        }}
      />
      <LumosLessonContent
        dictionary={dictionary.lumos || {}}
        lang={lang}
        schoolId={schoolId}
        subdomain={subdomain}
        lesson={lesson}
        quizQuestions={lessonContent.questions}
        study={
          study && (
            <LessonStudySection
              study={study}
              dictionary={dictionary.lumos || {}}
            />
          )
        }
        // Identifies the viewer in the player's forensic watermark. Without
        // it the watermark renders nothing at all, which is how it silently
        // did nothing until 2026-08-14.
        viewer={{
          id: session.user.id,
          email: session.user.email ?? null,
        }}
      />
    </>
  )
}
