// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

// Client-side helpers for the upload form. Browser-only (canvas, media elements).

/** WCAG: white text passes 4.5:1 when the background's luminance is <= 0.1833. */
const MAX_LUMINANCE = 0.1833

const lin = (c: number) => {
  const s = c / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}
const luminance = (r: number, g: number, b: number) =>
  0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
const hex = (n: number) =>
  Math.round(Math.max(0, Math.min(255, n)))
    .toString(16)
    .padStart(2, "0")

/** Darken (toward black) until white text on the colour passes contrast. */
export function darkenForWhiteText(r: number, g: number, b: number): string {
  let k = 1
  while (k > 0.05 && luminance(r * k, g * k, b * k) > MAX_LUMINANCE) k -= 0.03
  return `#${hex(r * k)}${hex(g * k)}${hex(b * k)}`
}

/** The cover's average colour (a 24x24 canvas), darkened for white text. */
export async function accentFromImage(file: Blob): Promise<string | null> {
  try {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.decoding = "async"
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error("image"))
      img.src = url
    })
    const size = 24
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = size
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, size, size)
    URL.revokeObjectURL(url)
    const { data } = ctx.getImageData(0, 0, size, size)
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue
      r += data[i]
      g += data[i + 1]
      b += data[i + 2]
      n++
    }
    if (n === 0) return null
    return darkenForWhiteText(r / n, g / n, b / n)
  } catch {
    return null
  }
}

/** Duration in whole seconds, from a hidden element's `loadedmetadata`. */
export function readDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement(
      file.type.startsWith("video/") ? "video" : "audio"
    )
    const url = URL.createObjectURL(file)
    const done = (sec: number) => {
      URL.revokeObjectURL(url)
      el.removeAttribute("src")
      resolve(sec)
    }
    el.preload = "metadata"
    el.onloadedmetadata = () =>
      done(Number.isFinite(el.duration) ? Math.round(el.duration) : 0)
    el.onerror = () => done(0)
    el.src = url
  })
}

/** PUT a file to a presigned URL, reporting 0-100. Resolves on 2xx. */
export function putWithProgress(
  url: string,
  file: Blob,
  headers: Record<string, string>,
  onProgress: (percent: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("PUT", url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
    }
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`upload ${xhr.status}`))
    xhr.onerror = () => reject(new Error("network"))
    xhr.send(file)
  })
}
