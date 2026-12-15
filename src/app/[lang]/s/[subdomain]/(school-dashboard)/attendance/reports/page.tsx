// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { type Metadata } from "next"
import { auth } from "@/auth"
import { SearchParams } from "nuqs/server"

import { db } from "@/lib/db"
import { getTenantContext } from "@/lib/tenant-context"
import { type Locale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { AttendanceAccessDenied } from "@/components/school-dashboard/attendance/atom/access-denied"
import { ReportsContent } from "@/components/school-dashboard/attendance/reports/content"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: Locale }>
}): Promise<Metadata> {
  const { lang } = await params
  const d = (await getDictionary(lang)) as any
  const title = d?.school?.attendance?.title ?? "Attendance"
  const section = d?.attendanceHub?.sections?.reports?.records ?? "Records"
  return { title: `${title} · ${section}` }
}

interface Props {
  params: Promise<{ lang: Locale; subdomain: string }>
  searchParams: Promise<SearchParams>
}

export default async function Page({ params, searchParams }: Props) {
  // Parallel data fetching
  const [{ lang }, dictionary, sp, session] = await Promise.all([
    params,
    getDictionary((await params).lang),
    searchParams,
    auth(),
  ])

  // Staff only
  const staffRoles = ["ADMIN", "TEACHER", "STAFF", "DEVELOPER"]
  if (!staffRoles.includes(session?.user?.role ?? "")) {
    return <AttendanceAccessDenied lang={lang} />
  }

  // The school's name heads the exported PDF/Excel.
  const { schoolId } = await getTenantContext()
  const school = schoolId
    ? await db.school.findUnique({
        where: { id: schoolId },
        select: { name: true, nameEn: true },
      })
    : null
  const schoolName =
    lang === "en" ? school?.nameEn || school?.name : school?.name

  return (
    <ReportsContent
      dictionary={dictionary}
      locale={lang}
      schoolName={schoolName}
      initialFilters={{
        sectionId: sp.sectionId as string | undefined,
        studentId: sp.studentId as string | undefined,
        status: sp.status as string | undefined,
        from: sp.from as string | undefined,
        to: sp.to as string | undefined,
      }}
    />
  )
}
