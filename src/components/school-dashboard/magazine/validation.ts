// Copyright (c) 2025-present databayt
// Licensed under SSPL-1.0 -- see LICENSE for details

import { z } from "zod"

import { MAX_PAGES } from "./permissions"

const hex = /^#[0-9a-fA-F]{6}$/

export const pageInputSchema = z.object({
  // A storage key under this issue's prefix (checked in core), or an https URL.
  imageKey: z.string().trim().max(500).optional().nullable(),
  imageUrl: z.string().trim().max(1000).optional().nullable(),
  width: z.number().int().min(1).max(20000).optional().nullable(),
  height: z.number().int().min(1).max(20000).optional().nullable(),
  section: z.string().trim().max(60).optional().nullable(),
  title: z.string().trim().max(200).optional().nullable(),
  summary: z.string().trim().max(2000).optional().nullable(),
  kind: z.enum(["PAGE", "GAME"]).default("PAGE"),
  order: z.number().int().min(0).optional(),
})

export const issueCreateSchema = z.object({
  // Client-chosen so the upload keys (which contain it) exist before the row.
  id: z
    .string()
    .regex(/^[A-Za-z0-9-]{8,64}$/)
    .optional(),
  number: z.number().int().min(1).max(100000),
  title: z.string().trim().min(1).max(300),
  editorLetter: z.string().trim().max(8000).optional().nullable(),
  coverKey: z.string().trim().max(500).optional().nullable(),
  coverUrl: z.string().trim().max(1000).optional().nullable(),
  accentColor: z.string().regex(hex).default("#6b4a2f"),
  pdfKey: z.string().trim().max(500).optional().nullable(),
  pages: z.array(pageInputSchema).max(MAX_PAGES).default([]),
  publish: z.boolean().default(false),
})

export const issueUpdateSchema = issueCreateSchema
  .omit({ id: true, publish: true, accentColor: true, pages: true })
  .partial()
  .extend({
    accentColor: z.string().regex(hex).optional(),
    pages: z.array(pageInputSchema).max(MAX_PAGES).optional(),
  })

export const readSchema = z.object({
  lastPage: z.number().int().min(0).max(100000),
})

export const presignSchema = z.object({
  issueId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  kind: z.enum(["page", "cover", "pdf"]),
  filename: z.string().min(1).max(300),
  contentType: z.string().min(1).max(100),
  size: z.number().int().positive(),
})

export type PageInput = z.infer<typeof pageInputSchema>
export type IssueCreateInput = z.infer<typeof issueCreateSchema>
export type IssueUpdateInput = z.infer<typeof issueUpdateSchema>
