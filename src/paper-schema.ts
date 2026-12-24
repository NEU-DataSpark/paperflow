import { z } from "zod"

import { ALIAS_PATTERN, parseRef, type RefKind } from "./paper-ref.ts"
import { SUPPORTED_MAJOR } from "./schema.ts"

// Metadata schema of the objects in a paper root (the file that marks it is PAPER.yaml). See docs/use-cases/uc-3-author.md.
// A paper reads studies and never writes to them. Like a study, it is a folder of small files; unknown fields are kept and ignored,
// and a file that does not match is reported as E-SCHEMA. Rules that need more than the shape (do the references resolve, is a hypothesis accounted for)
// belong to the paper validation, not here.
// Names of files, ID prefixes and vocabularies are provisional until the CLI uses them.

export { SUPPORTED_MAJOR }

export const version = z.string().regex(/^\d+\.\d+$/, 'must look like "1.0"')
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[0-9:.+\-Z]+)?$/, "must be a date (2026-12-20) or an RFC 3339 timestamp")
export const sha = z.string().regex(/^[0-9a-f]{64}$/, "must be a lowercase SHA-256")

/** `PS-1`, `PS-2.1`: paper sections are numbered without padding, like report sections `R-1`, `R-3.2`. */
export const paperSectionId = z.string().regex(/^PS-\d+(\.\d+)*$/, "must look like PS-1 or PS-2.1")
/** `V-001`: one review comment. */
export const reviewId = z.string().regex(/^V-\d{3,}$/, "must look like V-001")
/** `v1`, `v2`: a snapshot of the paper. */
export const snapshotVersion = z.string().regex(/^v\d+$/, "must look like v1")

const qualified = (kinds?: RefKind[]) =>
  z.string().refine(
    (text) => {
      const ref = parseRef(text)
      return ref !== undefined && (kinds === undefined || kinds.includes(ref.kind))
    },
    kinds ? `must be alias:ID of a ${kinds.join(" or ")}, like assoc:${kinds[0] === "hypothesis" ? "H-001" : kinds[0] === "section" ? "R-1" : "P-001"}` : "must be alias:ID, like assoc:H-001",
  )

/** Any object of a study: `assoc:H-001`. */
export const anyRef = qualified()
export const hypothesisRef = qualified(["hypothesis"])
export const reportSectionRef = qualified(["section"])

export const PaperSchema = z.looseObject({
  name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  title: z.string().optional(),
  schema_version: version,
  language: z.string().optional(),
  /** Free text: where the paper is meant to go. Paperflow does not read it. */
  venue: z.string().optional(),
  /** Alias → path of a study root, relative to this root. The alias is part of every reference to a study object. */
  studies: z
    .record(z.string(), z.string().min(1))
    .refine((m) => Object.keys(m).length > 0, "a paper needs at least one study")
    .refine((m) => Object.keys(m).every((alias) => ALIAS_PATTERN.test(alias)), "an alias is lowercase letters, digits, - and _, and starts with a letter"),
})

export const SELECTION_ROLES = ["result", "limitation"] as const

/** scope.yaml: what the paper is about. Every hypothesis of a referenced study is selected or excluded with a reason, a retired one too when it was frozen or judged. */
export const ScopeSchema = z.looseObject({
  schema_version: version,
  main_claim: z.string().min(1),
  decided_by: z.string().optional(),
  selected: z
    .array(
      z.looseObject({
        ref: hypothesisRef,
        /** `result`: reported as a finding. `limitation`: only in limitations or future work (an untested hypothesis can only be this). */
        role: z.enum(SELECTION_ROLES),
        note: z.string().optional(),
      }),
    )
    .default([]),
  excluded: z.array(z.looseObject({ ref: hypothesisRef, reason: z.string().min(1) })).default([]),
})

export const MATERIAL_ROLES = ["claim", "evidence", "background", "method", "limits", "dropped"] as const

/** materials.yaml: the role of each object the paper draws on. The set of objects the paper uses is derived from references, not stored here. */
export const MaterialsSchema = z.looseObject({
  schema_version: version,
  sorted_by: z.string().optional(),
  items: z.array(z.looseObject({ ref: anyRef, role: z.enum(MATERIAL_ROLES), note: z.string().optional() })).default([]),
})

export const productRef = qualified(["product"])

/** How a block shows its product. A paper keeps to the values a viewer or typesetter draws, so a typo does not quietly turn a figure into a table. */
export const BLOCK_KINDS = ["chart", "table", "image"] as const

/** One product placed in a paper section with its own text: `{product: assoc:P-001, as: chart, chart: rate}`. */
const PaperBlock = z.looseObject({
  product: productRef,
  as: z.enum(BLOCK_KINDS),
  /** One of the charts the product declares; checked by the paper validation (E-CHART). */
  chart: z.string().min(1).optional(),
})

export const SECTION_KINDS = ["abstract", "introduction", "related_work", "methods", "results", "discussion", "limitations", "conclusion", "appendix", "other"] as const

const OutlineSection = z
  .looseObject({
    id: paperSectionId,
    title: z.string().min(1),
    kind: z.enum(SECTION_KINDS),
    status: z.enum(["active", "retired"]).default("active"),
    superseded_by: z.string().optional(),
    /** The hypotheses this section reports. */
    answers: z.array(hypothesisRef).default([]),
    /** Study objects the section draws on. */
    uses: z.array(anyRef).default([]),
    /** The content is a study's report section, taken as it is. */
    from: reportSectionRef.optional(),
    /** The content is this paper's own text: `text.md#ps-3`. */
    text: z
      .string()
      .regex(/^[^#\s]+#[a-z0-9-]+$/, "must look like text.md#ps-3")
      .optional(),
    /** The own text replaces a study's report section. Never blocked: it is recorded, with the hash of that section at the time. */
    overrides: reportSectionRef.optional(),
    overrides_sha256: sha.optional(),
    /** Products of a study shown after the own text, in this order: the same vocabulary as the blocks of a report section, with the product as alias:ID. */
    blocks: z.array(PaperBlock).default([]),
  })
  .superRefine((s, ctx) => {
    const fail = (message: string, path: string) => ctx.addIssue({ code: "custom", message, path: [path] })
    if (s.status === "retired") return
    if ((s.from === undefined) === (s.text === undefined)) fail("a section has exactly one source of content: from (a report section) or text (its own)", s.from ? "from" : "text")
    if (s.from !== undefined && s.blocks.length > 0) fail("blocks needs the paper's own text; a section that takes a report section shows that section's blocks", "blocks")
    if (s.overrides && !s.text) fail("overrides needs the paper's own text", "overrides")
    if (s.overrides && !s.overrides_sha256) fail("overrides needs overrides_sha256, the hash of the replaced section", "overrides_sha256")
    if (s.overrides_sha256 && !s.overrides) fail("overrides_sha256 without overrides", "overrides_sha256")
  })

/** outline.yaml: the sections in reading order. Nesting is in the ID (`PS-2.1` is under `PS-2`), as for report sections. */
export const OutlineSchema = z.looseObject({
  schema_version: version,
  sections: z.array(OutlineSection).default([]),
})

export const DISPOSITIONS = ["pending", "addressed", "partly", "declined"] as const

/** Who raised a comment: a person, or an AI reviewer run with `paperflow paper ai-review` (a battle test before the real review). */
export const REVIEWERS = ["human", "ai"] as const

/** reviews/V-001.yaml: one reviewer comment. Only the gist and the response are stored, never the full text or the reviewer's identity. */
export const ReviewSchema = z
  .looseObject({
    id: reviewId,
    schema_version: version,
    /** The snapshot the comment is about. */
    on: snapshotVersion,
    /** An anonymous label such as `R1`, or the ID of the AI reviewer in the team file (`codex-referee`). */
    label: z.string().min(1),
    /** `ai` for a comment from an AI reviewer. Absent means a person. */
    reviewer: z.enum(REVIEWERS).default("human"),
    /** The program that played the AI reviewer, such as `claude` or `codex`, or `manual` when its answer was pasted in. Only for `reviewer: ai`. */
    agent: z.string().min(1).optional(),
    /** The model and the reasoning effort the AI reviewer ran with, when its profile names them. Only for `reviewer: ai`. */
    model: z.string().min(1).optional(),
    effort: z.string().min(1).optional(),
    gist: z.string().min(1),
    /** What the comment concerns: study objects (`assoc:P-001`) or paper sections (`PS-2`). */
    concerns: z.array(z.string().refine((s) => parseRef(s) !== undefined || paperSectionId.safeParse(s).success, "must be alias:ID or PS-N")).default([]),
    disposition: z.enum(DISPOSITIONS).default("pending"),
    response: z.string().optional(),
    /** Before revisions: what was changed because of the comment. Still read, but new work lists its changes in an item of `revisions/vN.yaml`. */
    changes: z.array(z.string().refine((s) => parseRef(s) !== undefined || paperSectionId.safeParse(s).success, "must be alias:ID or PS-N")).default([]),
    responded_by: z.string().optional(),
    /** Before revisions: the snapshot that settled the comment, typed by hand. It is now derived from the revisions. */
    resolved_in: snapshotVersion.optional(),
  })
  .superRefine((r, ctx) => {
    for (const key of ["agent", "model", "effort"] as const)
      if (r[key] !== undefined && r.reviewer !== "ai") ctx.addIssue({ code: "custom", message: `${key} is only for a comment from an AI reviewer (reviewer: ai)`, path: [key] })
    if (r.disposition !== "pending" && !r.response?.trim())
      ctx.addIssue({ code: "custom", message: `a ${r.disposition} comment needs a response${r.disposition === "declined" ? " that gives the reason" : ""}`, path: ["response"] })
  })

/** A full Git object name: SHA-1 or SHA-256. */
export const commit = z.string().regex(/^([0-9a-f]{40}|[0-9a-f]{64})$/, "must be a full Git commit name")

/** snapshots/v1.yaml: the paper as it was when it was submitted. Lists are sorted, so the file is deterministic. */
export const SnapshotSchema = z.looseObject({
  schema_version: version,
  version: snapshotVersion,
  taken_at: date.optional(),
  based_on: snapshotVersion.optional(),
  /** The commit of each study's repository when the snapshot was taken (schema 1.1). `dirty`: the snapshot was forced over uncommitted changes in it. */
  studies: z.record(z.string(), z.looseObject({ commit, dirty: z.boolean().optional() })).optional(),
  /** The snapshot was forced over uncommitted changes in the paper itself. */
  dirty: z.boolean().optional(),
  /** Hash of the record of every study object the paper used. */
  objects: z.array(z.looseObject({ ref: anyRef, sha256: sha })).default([]),
  /** Hash of the text of every paper section, whether its own or the report section it takes. */
  sections: z.array(z.looseObject({ id: paperSectionId, sha256: sha })).default([]),
})

/** `A-1`: one work item of a revision. */
export const itemId = z.string().regex(/^A-\d+$/, "must look like A-1")

export const ITEM_STATUSES = ["planned", "in_progress", "done", "dropped"] as const

/** `public`: the reason may be published with the revision (export index). `internal`: a record for the team only. */
export const VISIBILITIES = ["public", "internal"] as const

const changeRef = z.string().refine((s) => parseRef(s) !== undefined || paperSectionId.safeParse(s).success, "must be alias:ID or PS-N")

/** One piece of work between two versions: the comments it answers (none for a change nobody asked for), why, and what it changed. */
const RevisionItem = z.looseObject({
  id: itemId,
  comments: z.array(reviewId).default([]),
  reason: z.string().refine((s) => s.trim() !== "", "an item needs a reason"),
  /** No default: nothing is published or held back by accident. */
  visibility: z.enum(VISIBILITIES),
  status: z.enum(ITEM_STATUSES).default("planned"),
  /** A member ID of a study's team. */
  owner: z.string().min(1).optional(),
  /** What was changed: study objects (`assoc:Q-006`) and paper sections (`PS-6`). What lies downstream of them is derived, not listed. */
  changes: z.array(changeRef).default([]),
})

/** revisions/v3.yaml: the work that turns the snapshot `from` into the snapshot `version`. See docs/design/review-revisions.md. */
export const RevisionSchema = z.looseObject({
  schema_version: version,
  /** The snapshot this revision produces. */
  version: snapshotVersion,
  /** The latest snapshot when the revision was opened. */
  from: snapshotVersion,
  items: z.array(RevisionItem).default([]),
})

export type Paper = z.infer<typeof PaperSchema>
export type Scope = z.infer<typeof ScopeSchema>
export type Materials = z.infer<typeof MaterialsSchema>
export type Outline = z.infer<typeof OutlineSchema>
export type OutlineSectionRecord = z.infer<typeof OutlineSection>
export type PaperBlockRecord = z.infer<typeof PaperBlock>
export type Review = z.infer<typeof ReviewSchema>
export type Snapshot = z.infer<typeof SnapshotSchema>
export type Revision = z.infer<typeof RevisionSchema>
export type RevisionItemRecord = z.infer<typeof RevisionItem>
