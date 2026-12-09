// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import type { CSSProperties, ReactNode } from "react"
import {
  Award,
  BookOpen,
  Bus,
  CalendarDays,
  CalendarHeart,
  ClipboardCheck,
  DoorOpen,
  FileBarChart,
  FilePen,
  Globe,
  House,
  Languages,
  Megaphone,
  MessageCircle,
  NotebookPen,
  Smartphone,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Wallet,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"

import type { Brochure, IconName } from "./data"

export type Dir = "ltr" | "rtl"
type SheetProps = { data: Brochure; dir: Dir; className?: string }

// The databayt company profile's six layouts (marketing src/components/marketing/profile), recoloured in the Bilqalam palette (kun content/media/
// brand-kit.json → balqalam): Clay is the one accent, Oat the soft plate, Slate the ink.
const CLAY = "#d97757"
const CLAY_TEXT = "#b4532f" // darker clay for small text; brand clay stays on fills
const OAT = "#e3dacc"
const IVORY = "#faf9f5"
const SLATE = "#141413"
const CACTUS = "#bcd1ca"

// 210 × 297 mm sheet, sized in mm/pt so the screen preview and the PDF share one markup.
const sheet =
  "relative h-[297mm] w-[210mm] shrink-0 overflow-hidden bg-white text-black [print-color-adjust:exact] [-webkit-print-color-adjust:exact]"

// Body in Figtree / Plex Arabic; headings and big words in Bricolage (Plex in Arabic).
const BODY = { ltr: "var(--bro-body)", rtl: "var(--bro-arabic), var(--bro-body)" }
const DISPLAY_FONT = {
  ltr: "var(--bro-display)",
  rtl: "var(--bro-arabic), var(--bro-display)",
}
const DISPLAY = "[font-family:var(--pf-display)]"

function Frame({
  dir,
  className,
  children,
  bg,
  dark,
}: {
  dir: Dir
  className?: string
  children: ReactNode
  bg?: string
  dark?: boolean
}) {
  return (
    <section
      dir={dir}
      lang={dir === "rtl" ? "ar" : "en"}
      data-profile-sheet
      style={
        {
          fontFamily: BODY[dir],
          backgroundColor: bg,
          "--pf-display": DISPLAY_FONT[dir],
        } as CSSProperties
      }
      className={cn(
        sheet,
        "[&_h2]:[font-family:var(--pf-display)]",
        dark && "text-white",
        className
      )}
    >
      {children}
    </section>
  )
}

function Eyebrow({
  children,
  rtl,
  color,
}: {
  children: ReactNode
  rtl: boolean
  color?: string
}) {
  return (
    <span
      className={cn(
        "text-[8pt] leading-none font-semibold",
        !rtl && "tracking-[0.2em] uppercase"
      )}
      style={{ color }}
    >
      {children}
    </span>
  )
}

const ICONS: Record<IconName, LucideIcon> = {
  admission: UserPlus,
  students: Users,
  teachers: UserCheck,
  timetable: CalendarDays,
  attendance: ClipboardCheck,
  exams: FilePen,
  grades: Award,
  assignments: NotebookPen,
  live: Video,
  fees: Wallet,
  reports: FileBarChart,
  transport: Bus,
  library: BookOpen,
  events: CalendarHeart,
  classrooms: DoorOpen,
  announcements: Megaphone,
  messages: MessageCircle,
  parents: House,
  app: Smartphone,
  language: Languages,
  assistant: Sparkles,
}

function Interior({
  data,
  dir,
  n,
  className,
  children,
}: SheetProps & { n: number; children: ReactNode }) {
  return (
    <Frame dir={dir} className={cn("text-[#141413]", className)} bg={IVORY}>
      <div className="absolute inset-x-[18mm] top-[18mm] bottom-[22mm] flex flex-col">
        {children}
      </div>
      <div className="absolute inset-x-[18mm] bottom-[9mm] flex items-center justify-between border-t border-black/10 pt-[3mm] text-[7.5pt] leading-none text-[#73726c]">
        <span>{data.footer}</span>
        <span>
          {data.page} {n}
        </span>
      </div>
    </Frame>
  )
}

function Head({
  eyebrow,
  title,
  intro,
  rtl,
}: {
  eyebrow: string
  title: string
  intro: string
  rtl: boolean
}) {
  return (
    <div className="mb-[7mm] flex flex-col gap-[3mm]">
      <Eyebrow rtl={rtl} color={CLAY_TEXT}>
        {eyebrow}
      </Eyebrow>
      <h2
        className={cn(
          "m-0 text-[22pt] leading-[1.2] font-bold",
          !rtl && "tracking-[-0.03em]"
        )}
      >
        {title}
      </h2>
      <p className="m-0 max-w-[150mm] text-[10.5pt] leading-[1.7] font-light">
        {intro}
      </p>
    </div>
  )
}

function Quill({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- eager so the PDF never captures a blank mark
  return (
    <img
      src="/brochure/quill.png"
      alt=""
      loading="eager"
      decoding="sync"
      className={className}
    />
  )
}

/* 1 · Cover: clay page, the quill and name at the top, two-line headline with the oat bar, slate pill */
export function CoverSheet({ data, dir, className }: SheetProps) {
  const rtl = dir === "rtl"
  const c = data.cover
  const display = cn(
    DISPLAY,
    "text-[60pt] font-bold leading-[1.15]",
    !rtl && "tracking-[-0.03em]"
  )
  return (
    <Frame dir={dir} className={cn("text-[#141413]", className)} bg={CLAY}>
      <div className="absolute inset-x-[20mm] top-[20mm] flex items-center gap-[3mm]">
        <Quill className="size-[11mm]" />
        <span className={cn(DISPLAY, "text-[16pt] leading-none font-bold")}>
          {c.brand}
        </span>
      </div>

      <div className="absolute inset-x-[20mm] top-[100mm] flex flex-col items-start gap-[8mm] text-start">
        <span
          className={cn(
            "text-[12pt] leading-none font-medium",
            !rtl && "tracking-[0.2em] uppercase"
          )}
        >
          {c.label}
        </span>
        <div className="flex flex-col items-start">
          <span className={display}>{c.tagline}</span>
          <span className={display}>
            {c.lead && <>{c.lead} </>}
            <span className="relative inline-flex">
              <span
                aria-hidden
                className="absolute inset-x-[-2mm] top-[5.5mm] bottom-[3.5mm] rounded-[1.2mm]"
                style={{ backgroundColor: OAT }}
              />
              <span className="relative">{c.highlight}</span>
            </span>
          </span>
        </div>
      </div>

      <div className="absolute inset-x-[20mm] bottom-[22mm] flex justify-start">
        <a
          href={`https://${c.url}`}
          target="_blank"
          rel="noopener"
          className="flex h-[12mm] items-center gap-[3mm] rounded-full px-[10mm] text-[11pt] leading-none font-medium text-white no-underline"
          dir="ltr"
          style={{
            fontFamily: "var(--bro-body)",
            backgroundColor: SLATE,
          }}
        >
          <Globe className="size-[4.5mm]" strokeWidth={1.75} aria-hidden />
          {c.url}
        </a>
      </div>
    </Frame>
  )
}

/* 2 · Why: the quill on a slate square beside the story, a bold closing line, four role cards */
export function AboutSheet({ data, dir, className }: SheetProps) {
  const rtl = dir === "rtl"
  const a = data.about
  const body = a.paragraphs.slice(0, -1)
  const closing = a.paragraphs[a.paragraphs.length - 1]
  return (
    <Interior data={data} dir={dir} n={2} className={className}>
      <div className="mb-[8mm] flex flex-col gap-[3mm]">
        <Eyebrow rtl={rtl} color={CLAY_TEXT}>
          {a.eyebrow}
        </Eyebrow>
        <h2
          className={cn(
            "m-0 text-[20pt] leading-[1.25] font-light",
            !rtl && "tracking-[-0.03em]"
          )}
        >
          {a.title}
        </h2>
      </div>

      <div className="flex items-start gap-[9mm]">
        <div
          className="flex size-[42mm] shrink-0 items-center justify-center"
          style={{ backgroundColor: SLATE }}
        >
          <Quill className="size-[26mm] invert" />
        </div>
        <div className="flex flex-1 flex-col gap-[4mm]">
          {body.map((p) => (
            <p key={p} className="m-0 text-[11pt] leading-[1.7] font-light">
              {p}
            </p>
          ))}
          <p className="m-0 text-[11pt] leading-[1.7] font-bold">{closing}</p>
        </div>
      </div>

      <div className="mt-[12mm]">
        <div className="mb-[4mm] text-[11pt] font-semibold">{a.rolesTitle}</div>
        <div className="grid grid-cols-2 gap-[4mm]">
          {a.roles.map((m) => (
            <div
              key={m.title}
              className="flex flex-col gap-[1.5mm] rounded-[3mm] border border-black/15 px-[4.5mm] py-[6.5mm]"
            >
              <span
                className={cn(DISPLAY, "text-[12pt] leading-none font-bold")}
              >
                {m.title}
              </span>
              <span className="text-[8.5pt] leading-[1.55] font-light">
                {m.body}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Interior>
  )
}

/* 3 · Pillars: four large tiles, clay / slate / line / oat, as the profile's services page */
export function PillarsSheet({ data, dir, className }: SheetProps) {
  const rtl = dir === "rtl"
  const s = data.pillars
  const tones = ["clay", "dark", "line", "oat"] as const
  return (
    <Interior data={data} dir={dir} n={3} className={className}>
      <Head eyebrow={s.eyebrow} title={s.title} intro={s.intro} rtl={rtl} />
      <div className="grid grid-cols-2 gap-[4mm]">
        {s.items.map((it, i) => {
          const tone = tones[i]
          return (
            <div
              key={it.word}
              className={cn(
                "flex h-[92mm] flex-col justify-between rounded-[7mm] p-[7mm]",
                tone === "dark" && "text-white",
                tone === "line" && "border border-black/20"
              )}
              style={{
                backgroundColor:
                  tone === "clay"
                    ? CLAY
                    : tone === "oat"
                      ? OAT
                      : tone === "dark"
                        ? SLATE
                        : undefined,
              }}
            >
              <span
                className={cn(
                  DISPLAY,
                  "text-[30pt] leading-none font-bold",
                  !rtl && "tracking-[-0.04em]"
                )}
              >
                {it.word}
              </span>
              <div className="flex flex-col gap-[1.5mm]">
                <div className="text-[10.5pt] leading-[1.35] font-semibold">
                  {it.title}
                </div>
                <div className="text-[9pt] leading-[1.6] font-light">
                  {it.body}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </Interior>
  )
}

/* 4 · Screens: the profile's ruled product rows, with a real screen where the logo was */
export function ScreensSheet({ data, dir, className }: SheetProps) {
  const rtl = dir === "rtl"
  const w = data.screens
  const lang = rtl ? "ar" : "en"
  return (
    <Interior data={data} dir={dir} n={4} className={className}>
      <div className="mb-[5mm] flex flex-col gap-[3mm]">
        <Eyebrow rtl={rtl} color={CLAY_TEXT}>
          {w.eyebrow}
        </Eyebrow>
        <h2
          className={cn(
            "m-0 text-[22pt] leading-[1.2] font-bold",
            !rtl && "tracking-[-0.03em]"
          )}
        >
          {w.title}
        </h2>
        <p className="m-0 max-w-[140mm] text-[10pt] leading-[1.6] font-light">
          {w.intro}
        </p>
      </div>
      <div
        className="flex flex-1 flex-col border-t"
        style={{ borderColor: SLATE }}
      >
        {w.items.map((it) => (
          <div
            key={it.shot}
            className="flex flex-1 items-center gap-[6mm] border-b border-black/15 py-[2.5mm] last:border-b-0"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-[1.4mm]">
              <span
                className="text-[7.5pt] leading-none font-semibold"
                style={{ color: CLAY_TEXT }}
              >
                {it.label}
              </span>
              <span
                className={cn(
                  DISPLAY,
                  "text-[22pt] leading-[1.05] font-bold",
                  !rtl && "tracking-[-0.04em]"
                )}
              >
                {it.name}
              </span>
              <span className="text-[8.5pt] leading-[1.5] font-light">
                {it.line}
              </span>
            </div>
            {/* The content area, not the whole window: the image is drawn wider than the frame and
                pinned to the side away from the sidebar (right in English, left in Arabic). */}
            <div className="relative h-[40mm] w-[74mm] shrink-0 overflow-hidden rounded-[2.5mm] border border-black/10 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element -- eager so the PDF never captures a blank screen */}
              <img
                src={`/brochure/shots/${it.shot}-${lang}.jpg`}
                alt={it.name}
                loading="eager"
                decoding="sync"
                className="absolute top-[-1mm] w-[125%] max-w-none"
                style={rtl ? { left: "-1mm" } : { right: "-1mm" }}
              />
            </div>
          </div>
        ))}
      </div>
    </Interior>
  )
}

/* 5 · Modules: the profile's technology cards, an icon on a white square, a name and one line */
export function ModulesSheet({ data, dir, className }: SheetProps) {
  const rtl = dir === "rtl"
  const t = data.modules
  return (
    <Interior data={data} dir={dir} n={5} className={className}>
      <Head eyebrow={t.eyebrow} title={t.title} intro={t.lede} rtl={rtl} />
      <div className="flex flex-col gap-[5mm]">
        {t.groups.map((g) => (
          <section key={g.title} className="flex flex-col gap-[2.5mm]">
            <h3 className="m-0 text-[9.5pt] leading-none font-semibold">
              {g.title}
            </h3>
            <div className="grid grid-cols-3 gap-[2.5mm]">
              {g.items.map((it) => {
                const Icon = ICONS[it.icon]
                return (
                  <div
                    key={it.name}
                    className="flex min-w-0 items-start gap-[3mm] rounded-[4mm] p-[3.5mm]"
                    style={{ backgroundColor: OAT + "80" }}
                  >
                    <span className="flex size-[10mm] shrink-0 items-center justify-center rounded-[2.5mm] bg-white">
                      <Icon
                        className="size-[5.5mm]"
                        strokeWidth={1.6}
                        style={{ color: CLAY_TEXT }}
                        aria-hidden
                      />
                    </span>
                    <span className="flex min-w-0 flex-col gap-[0.8mm]">
                      <span className="text-[9.5pt] leading-[1.3] font-semibold">
                        {it.name}
                      </span>
                      <span className="text-[7.5pt] leading-[1.45] font-light text-[#73726c]">
                        {it.blurb}
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </Interior>
  )
}

/* 6 · Price + contact: the big number where the team was, then the profile's soft contact card */
export function PriceSheet({ data, dir, className }: SheetProps) {
  const rtl = dir === "rtl"
  const p = data.price
  return (
    <Interior data={data} dir={dir} n={6} className={className}>
      <Head eyebrow={p.eyebrow} title={p.title} intro={p.intro} rtl={rtl} />

      <div
        className="flex flex-col gap-[8mm] border-t pt-[9mm]"
        style={{ borderColor: SLATE }}
      >
        <div className="flex items-end gap-[4mm]">
          <span
            className={cn(
              DISPLAY,
              "text-[96pt] leading-[0.85] font-bold",
              !rtl && "tracking-[-0.05em]"
            )}
          >
            {p.amount}
          </span>
          <span className="flex flex-col gap-[1.5mm] pb-[2mm]">
            <span
              className={cn(DISPLAY, "text-[22pt] leading-none font-bold")}
              style={{ color: CLAY_TEXT }}
            >
              {p.currency}
            </span>
            <span className="text-[11pt] leading-none font-light">
              {p.unit}
            </span>
          </span>
        </div>
        <div className="grid grid-cols-3 gap-[4mm]">
          {p.facts.map((f, i) => (
            <div
              key={f.big}
              className="flex flex-col gap-[2mm] rounded-[4mm] p-[5mm]"
              style={{ backgroundColor: i === 0 ? CACTUS : OAT + "80" }}
            >
              <span
                className={cn(DISPLAY, "text-[15pt] leading-[1.1] font-bold")}
              >
                <bdi>{f.big}</bdi>
              </span>
              <span className="text-[8.5pt] leading-[1.5] font-light">
                {f.body}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-[12mm] flex flex-col gap-[4mm]">
        <div className="text-[11pt] font-semibold">{p.stepsTitle}</div>
        <ol className="m-0 grid list-none grid-cols-3 gap-[6mm] p-0">
          {p.steps.map((s, i) => (
            <li
              key={s.title}
              className="flex flex-col gap-[1.5mm] border-t border-black/15 pt-[3mm]"
            >
              <span
                className={cn(DISPLAY, "text-[12pt] leading-none font-bold")}
              >
                <span style={{ color: CLAY_TEXT }}>{i + 1}</span> {s.title}
              </span>
              <span className="text-[8.5pt] leading-[1.55] font-light">
                {s.body}
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div
        className="mt-auto flex items-center justify-between gap-[8mm] rounded-[9mm] px-[12mm] py-[10mm]"
        style={{ backgroundColor: OAT }}
      >
        <ul className="m-0 flex list-none flex-col gap-[2.5mm] p-0 text-[15pt] leading-[1.15] font-normal">
          {p.contact.map((v) => (
            <li key={v}>
              <bdi>{v}</bdi>
            </li>
          ))}
        </ul>
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG, must print crisp */}
        <img
          src="/brochure/qr.svg"
          alt="QR"
          loading="eager"
          decoding="sync"
          className="size-[48mm] shrink-0"
        />
      </div>
    </Interior>
  )
}

export const SHEETS = [
  CoverSheet,
  AboutSheet,
  PillarsSheet,
  ScreensSheet,
  ModulesSheet,
  PriceSheet,
]
