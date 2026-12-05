// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

/**
 * The chatbot's map of the product: every page route, the sidebar and
 * command-menu labels that lead to one, and the "new X" actions — each with
 * its Arabic and English label. Written to
 * src/components/chatbot/support-code-index.json, so the bot's search_code and
 * find_route tools can answer "where do I find X?" with a path.
 *
 * Labels and routes ONLY. No source text, no env names, no file contents: the
 * output is the product's own menu, nothing a visitor couldn't read by
 * clicking through it. Sorted and deterministic; committed, because Workers
 * have no file system.
 *
 *   node scripts/build-support-code-index.mjs          write the index
 *   node scripts/build-support-code-index.mjs --check  fail if it is out of date
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

const ROOT = new URL("..", import.meta.url).pathname
const APP = join(ROOT, "src/app/[lang]")
const I18N = join(ROOT, "src/components/internationalization")
const OUT = join(ROOT, "src/components/chatbot/support-code-index.json")
const MAX_BYTES = 300 * 1024

// Not the school's product: the operator console, the font licence pages,
// internal tooling.
const SKIP = /\((saas-dashboard|thmanyah)\)|internal-onboarding|wa-preview|(^|\/)test(\/|$)/

const read = (f) => JSON.parse(readFileSync(f, "utf8"))

/** All dictionary strings, en → ar, by walking both trees in step. */
function pairs() {
  const map = new Map()
  const files = []
  for (const f of ["en.json", "school-en.json"]) files.push([f, f.replace("en", "ar")])
  for (const f of readdirSync(join(I18N, "dictionaries/en")).sort())
    files.push([`dictionaries/en/${f}`, `dictionaries/ar/${f}`])
  const walk = (en, ar) => {
    if (typeof en === "string") {
      if (typeof ar === "string" && en.length < 60 && !map.has(en)) map.set(en, ar)
      return
    }
    if (en && typeof en === "object" && ar && typeof ar === "object")
      for (const k of Object.keys(en).sort()) walk(en[k], ar[k])
  }
  for (const [e, a] of files)
    if (existsSync(join(I18N, e)) && existsSync(join(I18N, a)))
      walk(read(join(I18N, e)), read(join(I18N, a)))
  return map
}

const toAr = pairs()
const school = read(join(I18N, "school-en.json")).school ?? {}
const sidebar = read(join(I18N, "en.json")).platform?.sidebar ?? {}

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
const human = (s) =>
  s.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase())

function* pages(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  )) {
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* pages(p)
    else if (e.name === "page.tsx") yield relative(APP, dir)
  }
}

function routeOf(rel) {
  const segs = rel
    .split("/")
    .filter((s) => s && !/^\(.*\)$/.test(s))
  // The school's pages live under s/[subdomain]; the visitor sees them on
  // their own host without that prefix.
  if (segs[0] === "s" && segs[1] === "[subdomain]") segs.splice(0, 2)
  const out = segs.map((s) =>
    s
      .replace(/^\[\[\.\.\.(.+)\]\]$/, ":$1*")
      .replace(/^\[\.\.\.(.+)\]$/, ":$1+")
      .replace(/^\[(.+)\]$/, ":$1")
  )
  return "/" + out.join("/")
}

/** The page's English title, when the dictionaries name it. */
function titleOf(route) {
  const statics = route.split("/").filter((s) => s && !s.startsWith(":"))
  const last = statics.at(-1)
  if (!last) return null
  const k = camel(last)
  const t = school[k]?.title
  if (typeof t === "string") return t
  const sb = human(last)
  if (sidebar[sb]) return sidebar[sb]
  return null
}

const items = new Map()
const add = (kind, route, en, ar) => {
  if (!en) return
  const key = `${kind}|${route}|${en}`
  if (!items.has(key))
    items.set(key, { kind, route, label_ar: ar ?? toAr.get(en) ?? "", label_en: en })
}

// Pages
const seen = new Set()
for (const rel of pages(APP)) {
  if (SKIP.test(rel)) continue
  const route = routeOf(rel)
  if (seen.has(route)) continue
  seen.add(route)
  const statics = route.split("/").filter((s) => s && !s.startsWith(":"))
  const en = titleOf(route) ?? (statics.length ? human(statics.at(-1)) : "Home")
  add("page", route, en)
}

// Menu labels and actions: the sidebar and the command menu.
const grab = (file, wanted) => {
  const src = readFileSync(join(ROOT, file), "utf8")
  // `title: "X"` ... `href: "/y"` within one object literal.
  const re = /title:\s*"([^"]+)"[^{}]*?(?:type:\s*"(\w+)"[^{}]*?)?href:\s*"(\/[^"]*)"/gs
  for (const m of src.matchAll(re)) {
    const type = m[2] ?? "navigation"
    wanted(m[1], type, m[3])
  }
}
grab("src/components/template/platform-sidebar/config.ts", (title, _t, href) =>
  add("label", href, title, sidebarAr(title))
)
grab("src/components/atom/generic-command-menu/platform-config.ts", (title, type, href) => {
  if (type === "action") add("action", href, title)
  else add("label", href, title, sidebarAr(title))
})

function sidebarAr(title) {
  const ar = read(join(I18N, "ar.json")).platform?.sidebar ?? {}
  return ar[title] ?? toAr.get(title)
}

const list = [...items.values()].sort(
  (a, b) =>
    a.kind.localeCompare(b.kind) ||
    a.route.localeCompare(b.route) ||
    a.label_en.localeCompare(b.label_en)
)
const json = JSON.stringify(list, null, 1) + "\n"
if (Buffer.byteLength(json) > MAX_BYTES) {
  console.error(`✗ support code index is ${Buffer.byteLength(json)} bytes (> ${MAX_BYTES})`)
  process.exit(1)
}

if (process.argv.includes("--check")) {
  const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : ""
  if (current !== json) {
    console.error("✗ support-code-index.json is out of date — run: node scripts/build-support-code-index.mjs")
    process.exit(1)
  }
  console.log(`✓ support code index up to date (${list.length} entries)`)
} else {
  writeFileSync(OUT, json)
  console.log(`✓ support code index: ${list.length} entries, ${Buffer.byteLength(json)} bytes`)
}
