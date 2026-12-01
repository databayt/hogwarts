"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import { useCallback, useEffect, useState, useTransition } from "react"
import {
  Calendar,
  Check,
  Clock,
  Copy,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Settings,
  Trash2,
  TriangleAlert,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { useToast } from "@/components/ui/use-toast"
import { type Locale } from "@/components/internationalization/config"
import { type Dictionary } from "@/components/internationalization/dictionaries"

import {
  applyTimetableStructure,
  copyPeriodsToYear,
  createPeriod,
  deletePeriod,
  getGradesForSelection,
  getPeriodsForTerm,
  getScheduleConfig,
  getSchoolYearsForSelection,
  getTermsForSelection,
  updatePeriod,
  upsertSchoolWeekConfig,
} from "../actions"
import { ScheduleConfigurator } from "./schedule-configurator"

const DAY_LABELS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
]

interface Props {
  dictionary: Dictionary["school"]
  lang: Locale
  /** Preset the schedule configurator opens on (the school's saved choice). */
  initialStructureSlug?: string
  /** Told after a structure is applied, so an embedding page can follow it. */
  onStructureApplied?: (slug: string) => void
  /**
   * Rendered inside another page (school configuration → schedule): drops the
   * page-level title and the preset picker, which that page already shows.
   */
  embedded?: boolean
}

type PeriodData = {
  id: string
  name: string
  order: number
  startTime: Date
  endTime: Date
  isBreak: boolean
  /** The grade whose bell this is; null = the whole school. */
  gradeId: string | null
  untimed: boolean
}

/** Select sentinel for "the whole school" (Radix forbids an empty value). */
const ALL_GRADES = "__all__"

type SchoolYear = { id: string; name: string; isCurrent: boolean }

export default function TimetableSettingsContent({
  dictionary,
  lang,
  initialStructureSlug,
  onStructureApplied,
  embedded,
}: Props) {
  const d = dictionary?.timetable
  const s = d?.settings as Record<string, string> | undefined
  const getDayLabel = (value: number, label: string) => {
    const dayKeys = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ]
    return (
      (d?.settings as Record<string, string> | undefined)?.[dayKeys[value]] ||
      label
    )
  }
  const listSeparator = lang === "ar" ? "، " : ", "
  // Structures write English period names ("Period 1", "Break", "Lunch");
  // show those in the page language. Names the school typed stay as typed.
  const periodLabel = (name: string) => {
    const numbered = /^period\s+(\d+)$/i.exec(name.trim())
    if (numbered) return `${d?.period || "Period"} ${numbered[1]}`
    if (/^break$/i.test(name.trim())) return d?.break || name
    if (/^lunch$/i.test(name.trim())) return d?.lunch || name
    return name
  }
  const periodShort = (name: string) => {
    const numbered = /^period\s+(\d+)$/i.exec(name.trim())
    return numbered ? numbered[1] : periodLabel(name)
  }
  // The day timeline reads left to right (period 1 first) in both languages,
  // like a clock face; its hour markers follow the page locale.
  const hourMarker = (hour: number) =>
    new Intl.DateTimeFormat(lang, { hour: "numeric", timeZone: "UTC" }).format(
      new Date(Date.UTC(1970, 0, 1, hour))
    )
  const { toast } = useToast()

  const [isPending, startTransition] = useTransition()
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const [terms, setTerms] = useState<{ id: string; label: string }[]>([])
  const [selectedTerm, setSelectedTerm] = useState<string>("")
  const [selectedYearId, setSelectedYearId] = useState<string>("")
  const [schoolYears, setSchoolYears] = useState<SchoolYear[]>([])

  const [workingDays, setWorkingDays] = useState<number[]>([0, 1, 2, 3, 4])
  const [lunchAfterPeriod, setLunchAfterPeriod] = useState<number | null>(null)
  const [periods, setPeriods] = useState<PeriodData[]>([])

  // Period management state
  const [isAddingPeriod, setIsAddingPeriod] = useState(false)
  const [editingPeriod, setEditingPeriod] = useState<PeriodData | null>(null)
  const [newPeriod, setNewPeriod] = useState({
    name: "",
    startTime: "",
    endTime: "",
    gradeId: null as string | null,
    untimed: false,
  })
  // Grades ring their own bells: which grade a period belongs to, and which
  // grade's bell the list is showing (ALL_GRADES = every period).
  const [grades, setGrades] = useState<Array<{ id: string; name: string }>>([])
  const [gradeFilter, setGradeFilter] = useState<string>(ALL_GRADES)
  const visiblePeriods =
    gradeFilter === ALL_GRADES
      ? periods
      : periods.filter((p) => !p.gradeId || p.gradeId === gradeFilter)
  const gradeName = (id: string | null) => grades.find((g) => g.id === id)?.name
  const [isCopyDialogOpen, setIsCopyDialogOpen] = useState(false)
  const [copyTargetYearId, setCopyTargetYearId] = useState<string>("")
  const [isApplyingStructure, setIsApplyingStructure] = useState(false)

  // Load terms and years on mount
  useEffect(() => {
    loadTerms()
    loadSchoolYears()
    getGradesForSelection()
      .then(({ grades }) => setGrades(grades))
      .catch(() => {
        // Grades are optional here — without them every period is school-wide
      })
  }, [])

  // Load config when term changes
  useEffect(() => {
    if (selectedTerm) {
      loadConfig()
    }
  }, [selectedTerm])

  const loadTerms = async () => {
    try {
      const { terms: fetchedTerms } = await getTermsForSelection()
      setTerms(fetchedTerms)
      if (fetchedTerms.length > 0) {
        setSelectedTerm(fetchedTerms[0].id)
      }
    } catch {
      setError(s?.error ?? "Failed to load terms")
    }
  }

  const loadSchoolYears = async () => {
    try {
      const { years } = await getSchoolYearsForSelection()
      setSchoolYears(years)
      // Periods are year-scoped: open on the current year (else the newest)
      // so the schedule tools are usable without an extra pick.
      const preferred = years.find((y) => y.isCurrent) ?? years[0]
      if (preferred) setSelectedYearId((prev) => prev || preferred.id)
    } catch {
      // Silently fail - years are optional for some operations
    }
  }

  const loadConfig = useCallback(async () => {
    startTransition(async () => {
      setError(null)
      setSuccess(null)
      try {
        const [configResult, periodsResult] = await Promise.all([
          getScheduleConfig({ termId: selectedTerm }),
          getPeriodsForTerm({ termId: selectedTerm }),
        ])

        setWorkingDays(configResult.config.workingDays)
        setLunchAfterPeriod(configResult.config.defaultLunchAfterPeriod ?? null)
        setPeriods(periodsResult.periods as PeriodData[])

        // Try to determine the year ID from the term
        // This is a workaround since terms have yearId
        if (periodsResult.periods.length > 0) {
          // Periods are year-scoped, so extract yearId from the context
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : (s?.error ?? "Failed to load settings")
        )
      }
    })
  }, [selectedTerm])

  const toggleDay = (day: number) => {
    setWorkingDays((prev) => {
      if (prev.includes(day)) {
        return prev.filter((d) => d !== day)
      }
      return [...prev, day].sort((a, b) => a - b)
    })
  }

  const handleSave = async () => {
    setIsSaving(true)
    setError(null)
    setSuccess(null)

    try {
      await upsertSchoolWeekConfig({
        termId: selectedTerm,
        workingDays,
        defaultLunchAfterPeriod: lunchAfterPeriod,
      })
      setSuccess(d?.settings?.settingsSaved || "Settings saved successfully")
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : (s?.error ?? "Failed to save settings")
      )
    } finally {
      setIsSaving(false)
    }
  }

  const formatTime = (date: Date) => {
    const d = new Date(date)
    return `${d.getUTCHours().toString().padStart(2, "0")}:${d.getUTCMinutes().toString().padStart(2, "0")}`
  }

  // Period CRUD handlers
  const handleAddPeriod = async () => {
    if (!newPeriod.name || !newPeriod.startTime || !newPeriod.endTime) {
      toast({
        title: s?.validationError ?? "Validation Error",
        description: s?.fillAllFields ?? "Please fill in all fields",
        variant: "destructive",
      })
      return
    }

    if (!selectedYearId) {
      toast({
        title: d?.settings?.selectSchoolYear || "Select School Year",
        description:
          d?.settings?.selectSchoolYearFirst ||
          "Please select a school year first",
        variant: "destructive",
      })
      return
    }

    try {
      await createPeriod({
        yearId: selectedYearId,
        name: newPeriod.name,
        startTime: newPeriod.startTime,
        endTime: newPeriod.endTime,
        gradeId: newPeriod.gradeId,
        untimed: newPeriod.untimed,
      })

      toast({
        title: d?.settings?.createPeriod || "Period Created",
        description: (d?.settings?.periodAddedDesc ?? "{name} added").replace(
          "{name}",
          newPeriod.name
        ),
      })
      setNewPeriod({
        name: "",
        startTime: "",
        endTime: "",
        gradeId: newPeriod.gradeId,
        untimed: false,
      })
      setIsAddingPeriod(false)
      loadConfig()
    } catch (err) {
      toast({
        title: s?.error ?? "Error",
        description:
          err instanceof Error ? err.message : (s?.error ?? "Failed to create"),
        variant: "destructive",
      })
    }
  }

  const handleUpdatePeriod = async () => {
    if (!editingPeriod) return

    try {
      await updatePeriod({
        periodId: editingPeriod.id,
        name: editingPeriod.name,
        startTime: formatTime(editingPeriod.startTime),
        endTime: formatTime(editingPeriod.endTime),
        gradeId: editingPeriod.gradeId,
        untimed: editingPeriod.untimed,
      })

      toast({ title: d?.settings?.editPeriod || "Period Updated" })
      setEditingPeriod(null)
      loadConfig()
    } catch (err) {
      toast({
        title: s?.error ?? "Error",
        description:
          err instanceof Error ? err.message : (s?.error ?? "Failed to update"),
        variant: "destructive",
      })
    }
  }

  const handleDeletePeriod = async (periodId: string, periodName: string) => {
    if (
      !confirm(
        s?.deleteConfirm?.replace("{name}", periodName) ??
          `Are you sure you want to delete "${periodName}"? This cannot be undone.`
      )
    ) {
      return
    }

    try {
      await deletePeriod({ periodId })
      toast({ title: s?.periodDeleted ?? "Period Deleted" })
      loadConfig()
    } catch (err) {
      toast({
        title: s?.error ?? "Error",
        description:
          err instanceof Error ? err.message : (s?.error ?? "Failed to delete"),
        variant: "destructive",
      })
    }
  }

  const handleCopyPeriods = async () => {
    if (!selectedYearId || !copyTargetYearId) return

    try {
      const result = await copyPeriodsToYear({
        sourceYearId: selectedYearId,
        targetYearId: copyTargetYearId,
        overwrite: false,
      })

      toast({
        title: d?.settings?.periodCopied || "Periods Copied",
        description: `${result.copiedCount} ${d?.settings?.copied || "copied"}, ${result.skippedCount} ${d?.settings?.skipped || "skipped"}`,
      })
      setIsCopyDialogOpen(false)
    } catch (err) {
      toast({
        title: s?.error ?? "Error",
        description:
          err instanceof Error ? err.message : (s?.error ?? "Failed to copy"),
        variant: "destructive",
      })
    }
  }

  const handleApplyStructure = async (slug: string) => {
    if (!selectedYearId) {
      toast({
        title: d?.settings?.selectSchoolYear || "Select School Year",
        description:
          d?.settings?.selectSchoolYearFirst ||
          "Please select a school year first",
        variant: "destructive",
      })
      return
    }

    setIsApplyingStructure(true)
    try {
      const result = await applyTimetableStructure({
        yearId: selectedYearId,
        structureSlug: slug,
        replaceExisting: periods.length > 0,
      })

      toast({
        title: d?.settings?.structureApplied || "Structure Applied",
        description: `${d?.settings?.created || "Created"} ${result.createdCount} ${d?.settings?.periods || "periods"}`,
      })
      onStructureApplied?.(slug)
      loadConfig()
    } catch (err) {
      toast({
        title: s?.error ?? "Error",
        description:
          err instanceof Error ? err.message : (s?.error ?? "Failed to apply"),
        variant: "destructive",
      })
    } finally {
      setIsApplyingStructure(false)
    }
  }

  const teachingPeriods = periods.filter((p) => !p.isBreak)

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <Card>
        <CardHeader className={cn(embedded && "hidden")}>
          <CardTitle className="flex items-center gap-2">
            <Settings className="h-5 w-5" />
            {d?.settings?.title || "Timetable Settings"}
          </CardTitle>
          <CardDescription>
            {d?.settings?.description ||
              "Configure periods, working days, and scheduling constraints"}
          </CardDescription>
        </CardHeader>
        <CardContent className={cn(embedded && "pt-6")}>
          <div className="flex flex-wrap gap-4">
            <div className="flex flex-col gap-2">
              <Label>{d?.settings?.term || "Term"}</Label>
              <Select value={selectedTerm} onValueChange={setSelectedTerm}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue
                    placeholder={d?.settings?.selectTerm || "Select term"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {terms.map((term) => (
                    <SelectItem key={term.id} value={term.id}>
                      {term.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <Label>
                {d?.settings?.schoolYear || "School Year (for periods)"}
              </Label>
              <Select value={selectedYearId} onValueChange={setSelectedYearId}>
                <SelectTrigger className="w-[180px]">
                  <SelectValue
                    placeholder={d?.settings?.selectYear || "Select year"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {schoolYears.map((year) => (
                    <SelectItem key={year.id} value={year.id}>
                      {year.name}{" "}
                      {year.isCurrent &&
                        `(${d?.settings?.current || "Current"})`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-end gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={loadConfig}
                disabled={isPending || !selectedTerm}
              >
                <RefreshCw
                  className={cn("me-2 h-4 w-4", isPending && "animate-spin")}
                />
                {d?.settings?.refresh || "Refresh"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Notifications */}
      {error && (
        <Alert variant="destructive">
          <TriangleAlert className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {success && (
        <Alert className="border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-950/20">
          <Check className="h-4 w-4 text-green-600" />
          <AlertDescription className="text-green-800 dark:text-green-200">
            {success}
          </AlertDescription>
        </Alert>
      )}

      {/* Loading */}
      {isPending && (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-64 w-full rounded-lg" />
        </div>
      )}

      {/* Schedule preset configurator — same UI as the onboarding schedule step */}
      {!isPending && selectedTerm && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Clock className="h-5 w-5" />
              {d?.settings?.scheduleTitle || "Schedule"}
            </CardTitle>
            <CardDescription>
              {d?.settings?.scheduleDescription ||
                "Pick a preset and fine-tune it, then fine-tune individual periods below."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {selectedYearId ? (
              <ScheduleConfigurator
                yearId={selectedYearId}
                applying={isApplyingStructure}
                dictionary={d?.settings}
                lang={lang}
                initialSlug={initialStructureSlug}
                hidePreset={embedded}
                onApply={handleApplyStructure}
              />
            ) : (
              <p className="text-muted-foreground text-sm">
                {d?.settings?.selectSchoolYearFirst ||
                  "Please select a school year first"}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Settings Content */}
      {!isPending && selectedTerm && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Working Days */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Calendar className="h-5 w-5" />
                {d?.settings?.workingDays || "Working Days"}
              </CardTitle>
              <CardDescription>
                {d?.settings?.workingDaysDesc ||
                  "Select which days of the week have scheduled classes"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {DAY_LABELS.map((day) => (
                  <button
                    key={day.value}
                    type="button"
                    onClick={() => toggleDay(day.value)}
                    className={cn(
                      "flex h-10 min-w-12 items-center justify-center rounded-full border-2 px-3 text-sm font-medium transition-all",
                      workingDays.includes(day.value)
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-muted-foreground/20 bg-muted text-muted-foreground hover:border-primary/50"
                    )}
                  >
                    {getDayLabel(day.value, day.label)}
                  </button>
                ))}
              </div>

              <div className="border-t pt-4">
                <p className="text-muted-foreground text-sm">
                  <strong>{d?.settings?.active || "Active"}:</strong>{" "}
                  {workingDays.length > 0
                    ? workingDays
                        .map((dayVal) =>
                          getDayLabel(
                            dayVal,
                            DAY_LABELS.find((l) => l.value === dayVal)?.label ||
                              ""
                          )
                        )
                        .join(listSeparator)
                    : d?.settings?.noDaysSelected || "No days selected"}
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Lunch Configuration */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Clock className="h-5 w-5" />
                {d?.settings?.breakAndLunch || "Break & Lunch"}
              </CardTitle>
              <CardDescription>
                {d?.settings?.breakAndLunchDesc ||
                  "Configure when lunch break occurs in the schedule"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-3">
                <Label>
                  {d?.settings?.lunchAfterPeriod || "Lunch After Period"}
                </Label>
                <Select
                  value={lunchAfterPeriod?.toString() || "none"}
                  onValueChange={(val) =>
                    setLunchAfterPeriod(val === "none" ? null : parseInt(val))
                  }
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={d?.settings?.selectPeriod || "Select period"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">
                      {d?.settings?.noLunchBreak || "No lunch break"}
                    </SelectItem>
                    {teachingPeriods.map((period, idx) => (
                      <SelectItem key={period.id} value={(idx + 1).toString()}>
                        {(d?.settings?.afterPeriod || "After Period") + " "}
                        {idx + 1}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-muted-foreground text-sm">
                  {d?.settings?.lunchBreakDesc ||
                    "The lunch break will appear after the selected period in the timetable grid"}
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Period Schedule - Full Width */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Clock className="h-5 w-5" />
                    {d?.settings?.periodSchedule || "Period Schedule"}
                  </CardTitle>
                  <CardDescription>
                    {d?.settings?.managePeriods ||
                      "Manage periods for the selected school year"}
                  </CardDescription>
                </div>
                <div className="flex gap-2">
                  {/* Preset selection moved to the Schedule configurator card
                      above (mirrors the onboarding schedule step). */}

                  {/* Copy Dialog */}
                  <Dialog
                    open={isCopyDialogOpen}
                    onOpenChange={setIsCopyDialogOpen}
                  >
                    <DialogTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={periods.length === 0}
                      >
                        <Copy className="me-2 h-4 w-4" />
                        {d?.settings?.copyToYear || "Copy to Year"}
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>
                          {d?.settings?.copyPeriodsTitle ||
                            "Copy Periods to Another Year"}
                        </DialogTitle>
                        <DialogDescription>
                          {d?.settings?.copyPeriodsDesc ||
                            "Copy all periods from current year to another school year"}
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label>
                            {d?.settings?.targetSchoolYear ||
                              "Target School Year"}
                          </Label>
                          <Select
                            value={copyTargetYearId}
                            onValueChange={setCopyTargetYearId}
                          >
                            <SelectTrigger>
                              <SelectValue
                                placeholder={
                                  d?.settings?.selectTargetYear ||
                                  "Select target year"
                                }
                              />
                            </SelectTrigger>
                            <SelectContent>
                              {schoolYears
                                .filter((y) => y.id !== selectedYearId)
                                .map((year) => (
                                  <SelectItem key={year.id} value={year.id}>
                                    {year.name}
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <DialogFooter>
                        <Button
                          variant="outline"
                          onClick={() => setIsCopyDialogOpen(false)}
                        >
                          {d?.settings?.cancel || "Cancel"}
                        </Button>
                        <Button
                          onClick={handleCopyPeriods}
                          disabled={!copyTargetYearId}
                        >
                          {d?.settings?.copyPeriods || "Copy Periods"}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>

                  {/* Add Period Dialog */}
                  <Dialog
                    open={isAddingPeriod}
                    onOpenChange={setIsAddingPeriod}
                  >
                    <DialogTrigger asChild>
                      <Button size="sm" disabled={!selectedYearId}>
                        <Plus className="me-2 h-4 w-4" />
                        {d?.settings?.addPeriod || "Add Period"}
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>
                          {d?.settings?.addNewPeriod || "Add New Period"}
                        </DialogTitle>
                        <DialogDescription>
                          {d?.settings?.createNewPeriod ||
                            "Create a new period for the schedule"}
                        </DialogDescription>
                      </DialogHeader>
                      <div className="space-y-4 py-4">
                        <div className="space-y-2">
                          <Label>
                            {d?.settings?.periodName || "Period Name"}
                          </Label>
                          <Input
                            placeholder={
                              d?.settings?.periodNamePlaceholder ||
                              "e.g., Period 1, Break, Lunch"
                            }
                            value={newPeriod.name}
                            onChange={(e) =>
                              setNewPeriod({
                                ...newPeriod,
                                name: e.target.value,
                              })
                            }
                          />
                        </div>
                        <PeriodBellFields
                          grades={grades}
                          gradeId={newPeriod.gradeId}
                          untimed={newPeriod.untimed}
                          labels={s}
                          onChange={(next) =>
                            setNewPeriod({ ...newPeriod, ...next })
                          }
                        />
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <Label>
                              {d?.settings?.startTime || "Start Time"}
                            </Label>
                            <Input
                              type="time"
                              value={newPeriod.startTime}
                              onChange={(e) =>
                                setNewPeriod({
                                  ...newPeriod,
                                  startTime: e.target.value,
                                })
                              }
                            />
                          </div>
                          <div className="space-y-2">
                            <Label>{d?.settings?.endTime || "End Time"}</Label>
                            <Input
                              type="time"
                              value={newPeriod.endTime}
                              onChange={(e) =>
                                setNewPeriod({
                                  ...newPeriod,
                                  endTime: e.target.value,
                                })
                              }
                            />
                          </div>
                        </div>
                      </div>
                      <DialogFooter>
                        <Button
                          variant="outline"
                          onClick={() => setIsAddingPeriod(false)}
                        >
                          {d?.settings?.cancel || "Cancel"}
                        </Button>
                        <Button onClick={handleAddPeriod}>
                          {d?.settings?.createPeriod || "Create Period"}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {periods.length === 0 ? (
                <div className="text-muted-foreground flex flex-col items-center justify-center py-12">
                  <Clock className="mb-4 h-12 w-12 opacity-50" />
                  <p>
                    {d?.settings?.noPeriodsConfigured ||
                      "No periods configured for this year"}
                  </p>
                  <p className="text-sm">
                    {d?.settings?.addPeriodsOrTemplate ||
                      "Add periods manually or use a template"}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {grades.length > 0 && (
                    <Select value={gradeFilter} onValueChange={setGradeFilter}>
                      <SelectTrigger className="w-56">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL_GRADES}>
                          {s?.allGrades ?? "All grades"}
                        </SelectItem>
                        {grades.map((g) => (
                          <SelectItem key={g.id} value={g.id}>
                            {g.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {/* Timeline visualization — decorative; the same period data
                      is listed textually below, so hide the positioned bars
                      from assistive tech to avoid a meaningless reading. */}
                  <div
                    aria-hidden="true"
                    dir="ltr"
                    className="bg-muted/50 relative h-16 overflow-hidden rounded-lg"
                  >
                    {visiblePeriods.map((period) => {
                      const start = new Date(period.startTime)
                      const end = new Date(period.endTime)
                      const totalMinutes = 16 * 60 // 6AM to 10PM = 16 hours
                      const startOffset =
                        (start.getUTCHours() - 6) * 60 + start.getUTCMinutes()
                      const duration =
                        (end.getUTCHours() - start.getUTCHours()) * 60 +
                        (end.getUTCMinutes() - start.getUTCMinutes())
                      const leftPercent = (startOffset / totalMinutes) * 100
                      const widthPercent = (duration / totalMinutes) * 100

                      return (
                        <div
                          key={period.id}
                          className={cn(
                            "absolute flex h-full items-center justify-center overflow-hidden rounded border text-xs font-medium",
                            period.isBreak
                              ? "bg-secondary border-secondary-foreground/20"
                              : "bg-primary text-primary-foreground"
                          )}
                          style={{
                            insetInlineStart: `${Math.max(0, leftPercent)}%`,
                            width: `${widthPercent}%`,
                          }}
                          title={`${periodLabel(period.name)}: ${formatTime(period.startTime)} - ${formatTime(period.endTime)}`}
                        >
                          <span className="truncate px-1">
                            {periodShort(period.name)}
                          </span>
                        </div>
                      )
                    })}
                    {/* Time markers */}
                    <div className="text-muted-foreground absolute start-0 bottom-0 w-full text-[10px]">
                      <span
                        className="absolute"
                        style={{ insetInlineStart: "0%" }}
                      >
                        {hourMarker(6)}
                      </span>
                      <span
                        className="absolute"
                        style={{ insetInlineStart: "25%" }}
                      >
                        {hourMarker(10)}
                      </span>
                      <span
                        className="absolute"
                        style={{ insetInlineStart: "50%" }}
                      >
                        {hourMarker(14)}
                      </span>
                      <span
                        className="absolute"
                        style={{ insetInlineStart: "75%" }}
                      >
                        {hourMarker(18)}
                      </span>
                    </div>
                  </div>

                  <Separator />

                  {/* Period List */}
                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {visiblePeriods.map((period) => (
                      <div
                        key={period.id}
                        className={cn(
                          "group relative rounded-lg border p-4",
                          period.isBreak
                            ? "bg-muted/50 border-dashed"
                            : "bg-muted"
                        )}
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span className="font-medium">
                            {periodLabel(period.name)}
                          </span>
                          <div className="flex items-center gap-1">
                            {period.gradeId && (
                              <Badge variant="outline" className="text-xs">
                                {gradeName(period.gradeId)}
                              </Badge>
                            )}
                            {period.isBreak &&
                              periodLabel(period.name) !== d?.break && (
                                <Badge variant="secondary" className="text-xs">
                                  {d?.break || "Break"}
                                </Badge>
                              )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100"
                              onClick={() => setEditingPeriod(period)}
                            >
                              <Settings className="h-3 w-3" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="text-destructive h-6 w-6 opacity-0 transition-opacity group-hover:opacity-100"
                              onClick={() =>
                                handleDeletePeriod(period.id, period.name)
                              }
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </div>
                        </div>
                        <p className="text-muted-foreground text-sm">
                          {period.untimed
                            ? (s?.noTime ?? "No time")
                            : `${formatTime(period.startTime)} - ${formatTime(period.endTime)}`}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Edit Period Dialog */}
      <Dialog
        open={!!editingPeriod}
        onOpenChange={(open) => !open && setEditingPeriod(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {d?.settings?.editPeriod || "Edit Period"}
            </DialogTitle>
          </DialogHeader>
          {editingPeriod && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label>{d?.settings?.periodName || "Period Name"}</Label>
                <Input
                  value={editingPeriod.name}
                  onChange={(e) =>
                    setEditingPeriod({ ...editingPeriod, name: e.target.value })
                  }
                />
              </div>
              <PeriodBellFields
                grades={grades}
                gradeId={editingPeriod.gradeId}
                untimed={editingPeriod.untimed}
                labels={s}
                onChange={(next) =>
                  setEditingPeriod({ ...editingPeriod, ...next })
                }
              />
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>{d?.settings?.startTime || "Start Time"}</Label>
                  <Input
                    type="time"
                    value={formatTime(editingPeriod.startTime)}
                    onChange={(e) =>
                      setEditingPeriod({
                        ...editingPeriod,
                        startTime: new Date(`1970-01-01T${e.target.value}:00Z`),
                      })
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label>{d?.settings?.endTime || "End Time"}</Label>
                  <Input
                    type="time"
                    value={formatTime(editingPeriod.endTime)}
                    onChange={(e) =>
                      setEditingPeriod({
                        ...editingPeriod,
                        endTime: new Date(`1970-01-01T${e.target.value}:00Z`),
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingPeriod(null)}>
              {d?.settings?.cancel || "Cancel"}
            </Button>
            <Button onClick={handleUpdatePeriod}>
              {d?.settings?.saveChanges || "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Save Button */}
      {!isPending && selectedTerm && (
        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? (
              <>
                <Loader2 className="me-2 h-4 w-4 animate-spin" />
                {d?.settings?.saving || "Saving..."}
              </>
            ) : (
              <>
                <Save className="me-2 h-4 w-4" />
                {d?.settings?.saveSettings || "Save Settings"}
              </>
            )}
          </Button>
        </div>
      )}

      {/* No Term Selected */}
      {!selectedTerm && !isPending && (
        <div className="text-muted-foreground py-12 text-center">
          <Settings className="mx-auto mb-4 h-12 w-12 opacity-50" />
          <p>
            {d?.settings?.selectTermToConfigure ||
              "Select a term to configure settings"}
          </p>
        </div>
      )}
    </div>
  )
}

/** Which grade's bell a period rings on, and whether it has a clock time. */
function PeriodBellFields({
  grades,
  gradeId,
  untimed,
  labels,
  onChange,
}: {
  grades: Array<{ id: string; name: string }>
  gradeId: string | null
  untimed: boolean
  labels: Record<string, string> | undefined
  onChange: (next: { gradeId?: string | null; untimed?: boolean }) => void
}) {
  return (
    <>
      {grades.length > 0 && (
        <div className="space-y-2">
          <Label>{labels?.periodGrade ?? "Grade"}</Label>
          <Select
            value={gradeId ?? ALL_GRADES}
            onValueChange={(v) =>
              onChange({ gradeId: v === ALL_GRADES ? null : v })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_GRADES}>
                {labels?.allGrades ?? "All grades"}
              </SelectItem>
              {grades.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex items-center justify-between gap-4">
        <Label htmlFor="period-untimed">
          {labels?.periodUntimed ?? "No clock time (numbered period only)"}
        </Label>
        <Switch
          id="period-untimed"
          checked={untimed}
          onCheckedChange={(checked) => onChange({ untimed: checked })}
        />
      </div>
    </>
  )
}
