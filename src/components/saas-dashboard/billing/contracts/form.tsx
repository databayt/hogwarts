"use client"

// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details
import * as React from "react"
import { useRouter } from "next/navigation"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ErrorToast, SuccessToast } from "@/components/atom/toast"

import { contractCreate } from "./actions"
import type { ContractsText } from "./types"

interface Props {
  schools: Array<{ id: string; name: string }>
  t: ContractsText
}

const toDay = (d: Date) => d.toISOString().slice(0, 10)

export function ContractForm({ schools, t }: Props) {
  const router = useRouter()
  const today = new Date()
  const nextYear = new Date(today)
  nextYear.setUTCFullYear(today.getUTCFullYear() + 1)

  const [schoolId, setSchoolId] = React.useState("")
  const [market, setMarket] = React.useState("SA")
  const [students, setStudents] = React.useState(250)
  const [startsAt, setStartsAt] = React.useState(toDay(today))
  const [endsAt, setEndsAt] = React.useState(toDay(nextYear))
  const [trialMonths, setTrialMonths] = React.useState(1)
  const [crm, setCrm] = React.useState("")
  const [busy, setBusy] = React.useState(false)

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!schoolId) return ErrorToast(t.chooseSchool)
    setBusy(true)
    try {
      const r = await contractCreate({
        schoolId,
        market,
        students,
        startsAt,
        endsAt,
        trialMonths,
        crmCompanyId: crm || undefined,
      })
      if (r.success) {
        SuccessToast(t.created)
        router.refresh()
      } else {
        ErrorToast(r.error.message)
      }
    } catch (err) {
      ErrorToast(err instanceof Error ? err.message : t.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="p-4">
      <form onSubmit={onSubmit} className="grid gap-3 md:grid-cols-4">
        <div className="md:col-span-2">
          <label className="text-muted-foreground mb-1 block text-xs">
            {t.school}
          </label>
          <Select value={schoolId} onValueChange={setSchoolId}>
            <SelectTrigger className="h-8">
              <SelectValue placeholder={t.chooseSchool} />
            </SelectTrigger>
            <SelectContent>
              {schools.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t.market}
          </label>
          <Select value={market} onValueChange={setMarket}>
            <SelectTrigger className="h-8">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="SA">{t.marketSA}</SelectItem>
              <SelectItem value="SD">{t.marketSD}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t.students}
          </label>
          <Input
            className="h-8"
            type="number"
            min={1}
            value={students}
            onChange={(e) => setStudents(Number(e.target.value))}
          />
        </div>
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t.startsAt}
          </label>
          <Input
            className="h-8"
            type="date"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
          />
        </div>
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t.endsAt}
          </label>
          <Input
            className="h-8"
            type="date"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
          />
        </div>
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t.trialMonths}
          </label>
          <Input
            className="h-8"
            type="number"
            min={0}
            max={6}
            value={trialMonths}
            onChange={(e) => setTrialMonths(Number(e.target.value))}
          />
        </div>
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t.crmCompanyId}
          </label>
          <Input
            className="h-8"
            value={crm}
            onChange={(e) => setCrm(e.target.value)}
          />
        </div>
        <div className="md:col-span-4">
          <Button size="sm" disabled={busy || !schoolId}>
            {t.create}
          </Button>
        </div>
      </form>
    </Card>
  )
}
