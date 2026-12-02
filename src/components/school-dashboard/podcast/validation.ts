// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { z } from "zod"

const hex = /^#[0-9a-fA-F]{6}$/

export const showCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  author: z.string().trim().min(1).max(200),
  description: z.string().trim().max(4000).optional().nullable(),
  coverUrl: z.string().trim().max(1000).optional().nullable(),
  accentColor: z.string().regex(hex).default("#6b4a2f"),
  category: z.string().trim().max(100).optional().nullable(),
  cadence: z.string().trim().max(100).optional().nullable(),
  published: z.boolean().default(true),
  order: z.number().int().min(0).max(10000).default(0),
})

export const showUpdateSchema = showCreateSchema.partial()

export const episodeCreateSchema = z.object({
  showId: z.string().min(1),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().max(8000).optional().nullable(),
  // A storage key from the presign step; or an https URL (external host).
  mediaKey: z.string().trim().max(500).optional().nullable(),
  mediaUrl: z.string().trim().max(1000).optional().nullable(),
  mediaType: z.enum(["AUDIO", "VIDEO"]).default("AUDIO"),
  durationSec: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600)
    .default(0),
  coverUrl: z.string().trim().max(1000).optional().nullable(),
  sizeBytes: z.number().int().min(0).optional().nullable(),
  publish: z.boolean().default(false),
})

export const episodeUpdateSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  description: z.string().trim().max(8000).optional().nullable(),
  coverUrl: z.string().trim().max(1000).optional().nullable(),
  durationSec: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600)
    .optional(),
})

export const progressSchema = z.object({
  positionSec: z
    .number()
    .min(0)
    .max(24 * 3600),
  completed: z.boolean(),
})

export const followSchema = z.object({ follow: z.boolean() })

export const presignSchema = z.object({
  kind: z.enum(["media", "cover"]),
  filename: z.string().min(1).max(300),
  contentType: z.string().min(1).max(100),
  size: z.number().int().positive(),
})

export type ShowCreateInput = z.infer<typeof showCreateSchema>
export type ShowUpdateInput = z.infer<typeof showUpdateSchema>
export type EpisodeCreateInput = z.infer<typeof episodeCreateSchema>
export type EpisodeUpdateInput = z.infer<typeof episodeUpdateSchema>
