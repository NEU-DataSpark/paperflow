import { z } from "zod"

import { ALIAS_PATTERN } from "./paper-ref.ts"
import { BLOCK_KINDS, anyRef, commit, date, hypothesisRef, productRef, sha, snapshotVersion, version } from "./paper-schema.ts"

// Metadata schema of the objects in a poster root (the file that marks it is POSTER.yaml). See docs/design/posters.md.
// A poster reads studies and never writes to them; unknown fields are kept and ignored, and a file that does not match is E-SCHEMA.
// Rules that need more than the shape (do the references resolve, is a number a cell) belong to the poster validation.

const words = z.string().refine((s) => s.trim() !== "", "must not be empty")
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a colour like "#1d3557"')

export const POSTER_UNITS = ["in", "mm", "cm"] as const

export const PosterSchema = z.looseObject({
  name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  title: words,
  subtitle: words.optional(),
  schema_version: version,
  language: z.string().optional(),
  /** Free text: where the poster is shown. Paperflow does not read it. */
  event: z.string().optional(),
  /** Names for the header. They are not actors and are not checked against a team. */
  authors: z.array(words).default([]),
  credits: z.string().optional(),
  footer: z.string().optional(),
  /** The printed size. Paperflow checks its shape only. */
  format: z.looseObject({ width: z.number().positive(), height: z.number().positive(), unit: z.enum(POSTER_UNITS) }).optional(),
  theme: z
    .looseObject({
      primary: color.optional(),
      accent: color.optional(),
      /** An image of the poster root, like assets/logo.png. */
      logo: z.string().min(1).optional(),
    })
    .optional(),
  /** Says the results are preliminary, and in what way. A poster with this note may show `partial` products. */
  preliminary: words.optional(),
  studies: z
    .record(z.string(), z.string().min(1))
    .refine((m) => Object.keys(m).length > 0, "a poster needs at least one study")
    .refine((m) => Object.keys(m).every((alias) => ALIAS_PATTERN.test(alias)), "an alias is lowercase letters, digits, - and _, and starts with a letter"),
})

export const TEXT_STYLES = ["plain", "callout", "banner", "note"] as const

/** The kinds of content a block holds; a block has exactly one of them, or `row`. */
export const CONTENT_KEYS = ["text", "stats", "product", "hypotheses", "asset"] as const

const PosterHypothesis = z
  .looseObject({ ref: hypothesisRef, label: words })
  // The badge is read from the record, so a verdict typed here would be silently ignored; say so instead.
  .refine((h) => !("verdict" in h) && !("status" in h), "the verdict is read from the hypothesis record; a poster cannot state one")

const content = {
  heading: words.optional(),
  /** A section of the poster's own prose: `text.md#question`. */
  text: z
    .string()
    .regex(/^[^#\s]+#[a-z0-9-]+$/, "must look like text.md#question")
    .optional(),
  style: z.enum(TEXT_STYLES).optional(),
  /** Large numbers with a label each. */
  stats: z
    .array(z.looseObject({ value: words, label: words }))
    .min(1)
    .optional(),
  product: productRef.optional(),
  as: z.enum(BLOCK_KINDS).optional(),
  chart: z.string().min(1).optional(),
  hypotheses: z.array(PosterHypothesis).min(1).optional(),
  /** An image of the poster root that is not a study product: a diagram, a logo, a QR code. */
  asset: z.string().min(1).optional(),
  alt: words.optional(),
}

interface Shape {
  [key: string]: unknown
}

const checkShape = (block: Shape, kinds: readonly string[], ctx: z.RefinementCtx) => {
  const fail = (message: string, path: string) => ctx.addIssue({ code: "custom", message, path: [path] })
  const present = kinds.filter((k) => block[k] !== undefined)
  if (present.length !== 1) fail(`a block has exactly one of ${kinds.join(", ")}`, present[1] ?? "(block)")
  if (block.style !== undefined && block.text === undefined) fail("style is only for a text block", "style")
  for (const key of ["as", "chart"] as const) if (block[key] !== undefined && block.product === undefined) fail(`${key} is only for a product block`, key)
  if (block.product !== undefined && block.as === undefined) fail(`a product block says how it is shown: as ${BLOCK_KINDS.join(", ")}`, "as")
  if (block.asset !== undefined && block.alt === undefined) fail("an asset block needs alt: what the image shows", "alt")
  if (block.alt !== undefined && block.asset === undefined) fail("alt is only for an asset block", "alt")
}

/** A block inside a row: any content but another row. */
const RowBlock = z.looseObject(content).superRefine((b, ctx) => {
  checkShape(b, CONTENT_KEYS, ctx)
  if ("row" in b) ctx.addIssue({ code: "custom", message: "a row cannot hold another row", path: ["row"] })
})

const PosterBlock = z.looseObject({ ...content, row: z.array(RowBlock).min(2).max(3).optional() }).superRefine((b, ctx) => checkShape(b, [...CONTENT_KEYS, "row"], ctx))

/** panels.yaml: the columns of the poster in order, each with its blocks. */
export const PanelsSchema = z.looseObject({
  schema_version: version,
  panels: z.array(z.looseObject({ title: words, blocks: z.array(PosterBlock).default([]) })).default([]),
})

/** snapshots/v1.yaml: the poster as it was printed. A poster is printed whole, so its own files are hashed as files. */
export const PosterSnapshotSchema = z.looseObject({
  schema_version: version,
  version: snapshotVersion,
  taken_at: date.optional(),
  based_on: snapshotVersion.optional(),
  studies: z.record(z.string(), z.looseObject({ commit, dirty: z.boolean().optional() })).optional(),
  dirty: z.boolean().optional(),
  /** Hash of the record of every study object the poster shows. */
  objects: z.array(z.looseObject({ ref: anyRef, sha256: sha })).default([]),
  /** Hash of POSTER.yaml, panels.yaml and every text file and image they name. */
  files: z.array(z.looseObject({ path: z.string().min(1), sha256: sha })).default([]),
})

export type Poster = z.infer<typeof PosterSchema>
export type Panels = z.infer<typeof PanelsSchema>
export type PosterBlockRecord = z.infer<typeof PosterBlock>
export type PosterContentRecord = z.infer<typeof RowBlock>
export type PosterSnapshot = z.infer<typeof PosterSnapshotSchema>
