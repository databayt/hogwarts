import * as React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const SCHOOL_NAME = "Greenfield Academy"

const pdfCalls: any[] = []

vi.mock("@/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u1", role: "ADMIN" } })),
}))

vi.mock("@/lib/tenant-context", () => ({
  getTenantContext: vi.fn(async () => ({
    schoolId: "school-1",
    subdomain: "demo",
    role: "ADMIN",
  })),
}))

// The database is always mocked: whichever lookup is used returns the school.
vi.mock("@/lib/db", () => {
  const school = {
    id: "school-1",
    name: "Greenfield Academy",
    nameEn: "Greenfield Academy",
    logoUrl: null,
  }
  return {
    db: {
      school: {
        findUnique: vi.fn(async () => school),
        findFirst: vi.fn(async () => school),
      },
    },
  }
})

vi.mock("@/components/internationalization/dictionaries", () => ({
  getDictionary: vi.fn(async () => ({})),
}))

vi.mock("@/components/internationalization/use-dictionary", () => ({
  useDictionary: () => ({ dictionary: undefined }),
}))

vi.mock("@/components/school-dashboard/attendance/actions", () => ({
  getAttendanceReport: vi.fn(async () => ({
    records: [],
    pagination: { total: 0, totalPages: 1 },
  })),
  getAttendanceStats: vi.fn(async () => ({
    total: 0,
    present: 0,
    absent: 0,
    late: 0,
    attendanceRate: 0,
  })),
  getAttendanceReportCsv: vi.fn(async () => ""),
  getSectionsForSelection: vi.fn(async () => ({
    success: true,
    data: { sections: [] },
  })),
}))

vi.mock("@/components/school-dashboard/attendance/ui/section-nav", () => ({
  AttendanceSectionNav: () => null,
}))

vi.mock("@/components/school-dashboard/attendance/atom/access-denied", () => ({
  AttendanceAccessDenied: () => <div>denied</div>,
}))

vi.mock(
  "@/components/school-dashboard/school/configuration/ui/segmented",
  () => ({ Segmented: () => null })
)

vi.mock("@/components/ui/select", () => ({
  Select: ({ children }: any) => <div>{children}</div>,
  SelectContent: ({ children }: any) => <div>{children}</div>,
  SelectItem: ({ children }: any) => <div>{children}</div>,
  SelectTrigger: ({ children }: any) => <div>{children}</div>,
  SelectValue: () => null,
}))

// Radix menus need real pointer events; render the items inline instead.
vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: any) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: any) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: any) => <div>{children}</div>,
  DropdownMenuLabel: ({ children }: any) => <div>{children}</div>,
  DropdownMenuSeparator: () => null,
  DropdownMenuItem: ({ children, onClick, disabled }: any) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}))

vi.mock(
  "@/components/school-dashboard/attendance/reports/pdf-generator",
  () => ({
    generateAttendancePDF: vi.fn(async (props: any) => {
      pdfCalls.push(props)
      return new Blob(["pdf"])
    }),
    downloadPDF: vi.fn(),
  })
)

import Page from "@/app/[lang]/s/[subdomain]/(school-dashboard)/attendance/reports/page"

describe("attendance reports PDF - school name", () => {
  beforeEach(() => {
    pdfCalls.length = 0
  })

  it("puts the school's name on the exported PDF, not the 'School' placeholder", async () => {
    const tree = await Page({
      params: Promise.resolve({ lang: "en", subdomain: "demo" }),
      searchParams: Promise.resolve({}),
    } as any)

    render(<>{tree}</>)

    fireEvent.click(await screen.findByText("Export PDF"))

    await waitFor(() => expect(pdfCalls.length).toBe(1))
    expect(pdfCalls[0].schoolName).toBe(SCHOOL_NAME)
  })
})
