import { z } from "zod"

import { PREFIX } from "./generated/metamodel.ts"

// Metadata schema of every object kind. Unknown fields are kept and ignored.
// A file that does not match is reported as E-SCHEMA. Rules that need more than the shape (links, hashes, vocabularies of records) live in validate.ts.

export const SUPPORTED_MAJOR = "1"

const idOf = (prefix: string) => z.string().regex(new RegExp(`^${prefix}-\\d{3,}$`), `must look like ${prefix}-001`)
export const sourceId = idOf(PREFIX.source)
export const hypothesisId = idOf(PREFIX.hypothesis)
export const innovationId = idOf(PREFIX.innovation)
export const questionId = idOf(PREFIX.question)
export const datasetId = idOf(PREFIX.dataset)
export const productId = idOf(PREFIX.product)
export const sectionId = z.string().regex(/^R-\d+(\.\d+)*$/, "must look like R-1 or R-3.2")

const version = z.string().regex(/^\d+\.\d+$/, 'must look like "1.0"')
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[0-9:.+\-Z]+)?$/, "must be a date (2026-12-20) or an RFC 3339 timestamp")
const ruleRef = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*@\d+$/, "must look like name@3")
const scalar = z.union([z.string(), z.number(), z.boolean()])

export const StudySchema = z.looseObject({
  name: z.string().min(1),
  title: z.string().optional(),
  schema_version: version,
  language: z.string().optional(),
  purpose: z.string().optional(),
  /** Path of the team file, relative to the study root. Several studies share a team by pointing to the same file. Without it, `TEAM.yaml` in the study root is read. Every study has a team. */
  team: z.string().min(1).optional(),
})

export const SOURCE_TYPES = ["paper", "web", "dataset", "document", "standard", "other"] as const

export const SourceSchema = z.looseObject({
  id: sourceId,
  schema_version: version,
  type: z.enum(SOURCE_TYPES),
  status: z.enum(["active", "retired"]).default("active"),
  superseded_by: z.string().optional(),
  csl: z.looseObject({}).optional(),
  url: z.string().optional(),
  accessed: date.optional(),
  copy: z
    .looseObject({
      file: z.string(),
      sha256: z.string(),
      text: z.string().optional(),
      text_sha256: z.string().optional(),
    })
    .optional(),
  license_note: z.string().optional(),
  verified: z
    .looseObject({
      status: z.enum(["verified", "unverified", "stale"]),
      by: z.string().optional(),
      date: date.optional(),
      method: z.enum(["read", "quote-check"]).optional(),
    })
    .optional(),
  tags: z.array(z.string()).default([]),
})

export const BASIS_ROLES = ["motivates", "defines_method", "provides_threshold", "baseline", "counterexample", "context"] as const
export const TEST_OPS = ["not_null", ">", ">=", "<", "<=", "==", "!=", "in", "between"] as const

const Combine = z.looseObject({ all: z.array(z.string()).optional(), any: z.array(z.string()).optional() })

export const HypothesisSchema = z.looseObject({
  id: hypothesisId,
  schema_version: version,
  title: z.string().min(1),
  statement: z.string().optional(),
  prediction: z.string().optional(),
  drafted_by: z.string().optional(),
  drafted_at: date.optional(),
  lifecycle: z.enum(["draft", "registered", "retired"]),
  registered_at: date.optional(),
  superseded_by: z.string().optional(),
  basis: z
    .array(
      z.looseObject({
        source: z.string(),
        role: z.enum(BASIS_ROLES),
        locator: z.string().optional(),
        claim: z.string().optional(),
        quote: z.string().optional(),
      }),
    )
    .default([]),
  expects: z.array(z.string()).default([]),
  report_slot: z.string().optional(),
  /** The research was started without an established innovation on purpose. Written by `waive` or `freeze --without-innovation`; it is always reported. */
  innovation_waiver: z.looseObject({ by: z.string().min(1), date: date, reason: z.string().min(1) }).optional(),
  decision_rule: z
    .looseObject({
      version: z.number().int().min(1),
      frozen_at: date,
      frozen_sha256: z.string().optional(),
      frozen_by: z.string().optional(),
      frozen_version: z.number().int().min(1).optional(),
      /** The questions the hypothesis is split into. Freezing the rule freezes this list. */
      questions: z.array(z.string()).default([]),
      tests: z
        .array(
          z.looseObject({
            id: z.string(),
            /** The question this test belongs to. */
            question: z.string(),
            product: z.string(),
            where: z.record(z.string(), scalar).default({}),
            field: z.string(),
            op: z.enum(TEST_OPS),
            value: z.unknown().optional(),
          }),
        )
        .default([]),
      support_if: Combine.optional(),
      refute_if: Combine.optional(),
    })
    .optional(),
  changes: z.array(z.looseObject({ date: date, version: z.number().int().optional(), what: z.string(), why: z.string().optional() })).default([]),
  verdict: z
    .looseObject({
      status: z.string(),
      judged_by: z.string().optional(),
      judged_at: date.optional(),
      evidence: z.array(z.string()).default([]),
      reasons: z.string().default(""),
    })
    .optional(),
})

/** `advance` goes beyond named prior work; `new` opens something no prior work addresses. */
export const INNOVATION_TYPES = ["advance", "new"] as const
/** The judgment whether the innovation has already been done. Only `not_done` lets it be established. */
export const NOVELTY_RESULTS = ["not_done", "done", "unclear"] as const

/** What is new in the research of a hypothesis, established by looking for existing work before the research starts. */
export const InnovationSchema = z.looseObject({
  id: innovationId,
  schema_version: version,
  title: z.string().min(1),
  /** What is new, in full. */
  statement: z.string().default(""),
  /** The hypothesis this innovation belongs to. */
  hypothesis: z.string(),
  type: z.enum(INNOVATION_TYPES),
  drafted_by: z.string().optional(),
  drafted_at: date.optional(),
  status: z.enum(["active", "retired"]).default("active"),
  superseded_by: z.string().optional(),
  /** Where and how existing work was looked for, including searches that found nothing. */
  search: z.array(z.looseObject({ where: z.string().min(1), query: z.string().min(1), date: date, by: z.string().optional(), result: z.string().optional() })).default([]),
  /** The closest existing work: what it did, and what it leaves open that this does. */
  prior_work: z.array(z.looseObject({ source: z.string(), done: z.string().default(""), difference: z.string().default("") })).default([]),
  assessment: z.looseObject({ result: z.string(), by: z.string().optional(), date: date.optional(), reasons: z.string().default("") }).optional(),
})

/** One question a hypothesis is split into: something that can be studied and answered on its own, with its own data. */
export const QuestionSchema = z.looseObject({
  id: questionId,
  schema_version: version,
  title: z.string().min(1),
  /** The question in full, as it was agreed with the people who read the study. */
  question: z.string().min(1),
  /** The hypothesis this question belongs to. */
  hypothesis: z.string(),
  /** How the question will be studied: the method, in plain language, as it was discussed. */
  approach: z.string().optional(),
  drafted_by: z.string().optional(),
  drafted_at: date.optional(),
  status: z.enum(["active", "retired"]).default("active"),
  superseded_by: z.string().optional(),
  data_needs: z.array(z.string()).default([]),
})

const Column = z.looseObject({
  name: z.string(),
  type: z.enum(["string", "int", "float", "bool", "date"]),
  role: z.string(),
  unit: z.string().optional(),
  format: z.string().optional(),
  label: z.string().optional(),
})

/** Chart types a product can declare. Paperflow Viewer draws them with Chart.js; any other renderer reads the same declaration. */
export const CHART_TYPES = ["line", "scatter", "bar", "dumbbell", "bubble"] as const
/** What a chart is for. The analyze-data Skill picks the type from the intent. */
export const CHART_INTENTS = ["trend", "comparison", "paired", "tradeoff", "distribution", "relation", "composition"] as const
const chartAxis = z.looseObject({ label: z.string().optional(), scale: z.enum(["linear", "log"]).optional(), zero: z.boolean().optional() })

/**
 * A chart declared on a product: which columns of its data table go on which axis. A declaration only names recorded columns and recorded values;
 * the CLI checks it against `columns` and the data, and never draws it. Type and vocabulary checks live in validate.ts (E-CHART).
 */
export const Chart = z.looseObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/, "must be lower case letters, digits and hyphens, like wer-by-speed"),
  type: z.string(),
  intent: z.string().optional(),
  title: z.string().min(1),
  /** What the chart shows, in words: the alt text, and the text a reader gets without the picture. */
  alt: z.string().min(1),
  x: z.looseObject({ column: z.string(), scale: z.enum(["linear", "log", "category"]).optional(), label: z.string().optional() }),
  /** One entry per measure drawn. `low` and `high` name the columns of an uncertainty interval, `axis: y2` puts the measure on a second axis. */
  y: z.array(z.looseObject({ column: z.string(), label: z.string().optional(), axis: z.enum(["y", "y2"]).optional(), low: z.string().optional(), high: z.string().optional() })).min(1),
  /** A column whose values split the rows into one series each (long format). */
  series: z.string().optional(),
  /** The column that sets the area of a bubble. */
  size: z.string().optional(),
  /** What `low` and `high` are, such as "95% CI, bootstrap over recordings". Required when an interval is drawn. */
  interval: z.string().optional(),
  axes: z.looseObject({ y: chartAxis.optional(), y2: chartAxis.optional() }).optional(),
  /** Lines at recorded values, such as the threshold of a decision rule. */
  references: z.array(z.looseObject({ axis: z.enum(["x", "y", "y2"]), value: z.number(), label: z.string().min(1) })).default([]),
})
export type Chart = z.infer<typeof Chart>

export const DatasetSchema = z.looseObject({
  id: datasetId,
  schema_version: version,
  title: z.string().min(1),
  status: z.enum(["active", "retired"]).default("active"),
  superseded_by: z.string().optional(),
  /** Datasets this one is derived from (for example the raw recordings that several datasets share). */
  derived_from: z.array(z.string()).default([]),
  method: z
    .looseObject({
      protocol: z.string().optional(),
      cites: z.array(z.looseObject({ source: z.string(), role: z.string().optional(), locator: z.string().optional() })).default([]),
      collect: z.string().optional(),
      params: z.record(z.string(), z.unknown()).optional(),
      environment: z.string().optional(),
    })
    .optional(),
  runs: z.string().optional(),
  collected_by: z.string().optional(),
  collected_at: date.optional(),
  raw: z.looseObject({ storage: z.enum(["git", "external"]), uri: z.string().optional(), readonly: z.boolean().optional() }),
  manifest: z.string(),
  tables: z.array(z.looseObject({ name: z.string(), file: z.string(), key: z.array(z.string()).default([]), columns: z.array(Column).default([]) })).default([]),
  derive: z.looseObject({ rules: z.array(z.string()).default([]), command: z.string().optional() }).optional(),
})

export const ManifestSchema = z.looseObject({
  schema_version: version,
  files: z.array(z.looseObject({ path: z.string(), sha256: z.string(), bytes: z.number().int().optional() })),
  dir_sha256: z.string(),
})

export const RuleSchema = z.looseObject({
  name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/),
  schema_version: version,
  version: z.number().int().min(1),
  status: z.enum(["active", "retired"]).default("active"),
  superseded_by: z.string().optional(),
  cites: z.array(z.looseObject({ source: z.string(), role: z.string().optional(), locator: z.string().optional() })).default([]),
  params: z.record(z.string(), z.unknown()).optional(),
  definitions: z.record(z.string(), z.unknown()).optional(),
  changes: z.array(z.looseObject({ version: z.number().int().optional(), date: date, what: z.string(), why: z.string().optional() })).default([]),
})

export const PRODUCT_KINDS = ["stat", "table", "chart", "matrix", "text"] as const
export const PRODUCT_STATUSES = ["ok", "partial", "failed", "not_computed"] as const

export const ProductRegistrySchema = z.looseObject({
  products: z
    .array(
      z.looseObject({
        id: z.string(),
        kind: z.string(),
        status: z.enum(["active", "retired"]).default("active"),
        superseded_by: z.string().optional(),
        inputs: z.array(z.string()).default([]),
        rules: z.array(ruleRef).default([]),
        answers: z.array(z.string()).default([]),
        tests: z.array(z.string()).default([]),
        params: z.record(z.string(), z.unknown()).optional(),
        builder: z.string().optional(),
        produced_with: z.string().optional(),
      }),
    )
    .default([]),
})

export const ProductSchema = z.looseObject({
  id: productId,
  schema_version: version,
  kind: z.string(),
  purpose: z.string().optional(),
  title: z.string().min(1),
  question: z.string().min(1),
  /** The questions this product answers. A product may combine the results of several questions. */
  answers: z.array(z.string()).default([]),
  tests: z.array(z.string()),
  inputs: z.array(z.looseObject({ ref: z.string(), sha256: z.string() })),
  rules: z.array(z.looseObject({ name: z.string(), version: z.number().int(), sha256: z.string() })),
  code: z.looseObject({ commit: z.string().nullable().optional(), sha256: z.string().nullable().optional() }),
  params: z.record(z.string(), z.unknown()),
  outputs: z.array(z.looseObject({ role: z.string(), path: z.string(), sha256: z.string() })),
  key: z.array(z.string()).optional(),
  columns: z.array(Column).optional(),
  /** Charts of the data table, declared by whoever builds the product. */
  charts: z.array(Chart).optional(),
  limits: z.array(z.looseObject({ text: z.string(), severity: z.enum(["info", "warn"]) })),
  status: z.enum(PRODUCT_STATUSES),
  status_note: z.string().default(""),
  built_by: z.string().optional(),
  built_at: z.string().optional(),
  links: z.array(z.looseObject({ rel: z.string(), target: z.string() })).default([]),
})

export const ReportSchema = z.looseObject({
  title: z.string(),
  language: z.string().optional(),
  sections: z
    .array(
      z.looseObject({
        id: sectionId,
        title: z.string(),
        status: z.enum(["active", "retired"]).default("active"),
        superseded_by: z.string().optional(),
        opening: z.string().optional(),
        written_by: z.string().optional(),
        written_at: date.optional(),
        answers: z.array(z.string()).default([]),
        uses: z.array(z.string()).default([]),
        blocks: z
          .array(z.looseObject({ product: z.string().optional(), as: z.string().optional(), chart: z.string().optional(), collapsed: z.boolean().optional(), text: z.string().optional() }))
          .default([]),
      }),
    )
    .default([]),
})

export const memberId = z.string().regex(/^[a-z][a-z0-9-]*$/, "must be lower case letters, digits and hyphens, starting with a letter, like alice or li-wei")
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date (2026-12-20)")

/** The local agent programs an AI reviewer runs in. */
export const AI_AGENTS = ["claude", "codex", "copilot", "antigravity", "grok"] as const
/** The built-in roles an AI reviewer can play. `referee` reviews the paper as a whole. */
export const AI_PERSONAS = ["referee", "skeptic", "methods", "statistics", "evidence", "clarity"] as const
/** A model name or an effort level, passed to the agent program as it is. */
const agentSetting = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/, "must be one word of letters, digits and . _ : / -, like opus, gpt-6.2-sol or high")

/**
 * An AI reviewer: a named profile that battle-tests the team's papers (`paperflow paper ai-review run --reviewer <id>`).
 * It is not a member: it never appears in an actor field. Several reviewers may use the same program with other models, efforts or briefs.
 */
export const AiReviewerSchema = z
  .looseObject({
    id: memberId,
    name: z.string().min(1).optional(),
    agent: z.enum(AI_AGENTS),
    /** The model, as the agent program names it (`--model`); absent for the program's default. */
    model: agentSetting.optional(),
    /** The reasoning effort, as the agent program names it (`low` ... `max`); absent for the program's default. */
    effort: agentSetting.optional(),
    /** A built-in role. */
    persona: z.enum(AI_PERSONAS).optional(),
    /** Instructions of the team's own, instead of or after the role. */
    brief: z.string().min(1).optional(),
    /** Most comments per review. */
    max: z.number().int().min(1).max(20).default(5),
  })
  .refine((r) => r.persona !== undefined || r.brief !== undefined, { message: "an AI reviewer needs a persona, a brief or both", path: ["persona"] })

/** The people who work on one or more studies. Every member has the period in which they belong to the team. */
export const TeamSchema = z.looseObject({
  schema_version: version,
  name: z.string().optional(),
  members: z
    .array(
      z.looseObject({
        /** The handle written in every actor field (`frozen_by`, `judged_by`, an assignee, ...). */
        id: memberId,
        name: z.string().min(1),
        role: z.string().optional(),
        /** First day in the team. */
        from: day,
        /** Last day in the team; absent while the member is still in it. */
        to: day.optional(),
      }),
    )
    .default([]),
  /** The AI reviewers the team may call on its papers. Each is called only by its ID. */
  ai_reviewers: z.array(AiReviewerSchema).default([]),
})

/** The stages work can be assigned for: every stage of `paperflow status` except `done`. */
export const PLAN_STAGES = ["innovation", "questions", "rule", "data", "products", "verdict", "report"] as const

/** Who is assigned which stage of which hypothesis, and when it is planned. Kept apart from the hypotheses, so planning never changes a research record. */
export const PlanSchema = z.looseObject({
  schema_version: version,
  assignments: z
    .array(
      z.looseObject({
        hypothesis: hypothesisId,
        stage: z.enum(PLAN_STAGES),
        assignee: z.string().min(1),
        /** Planned first day. */
        start: day.optional(),
        /** Planned last day. */
        due: day.optional(),
        /** The day the work actually started. When it finished is read from the records of the stage. */
        started: day.optional(),
        note: z.string().optional(),
      }),
    )
    .default([]),
})

export type StudyConfig = z.infer<typeof StudySchema>
export type Source = z.infer<typeof SourceSchema>
export type Hypothesis = z.infer<typeof HypothesisSchema>
export type Innovation = z.infer<typeof InnovationSchema>
export type Question = z.infer<typeof QuestionSchema>
export type Dataset = z.infer<typeof DatasetSchema>
export type Manifest = z.infer<typeof ManifestSchema>
export type Rule = z.infer<typeof RuleSchema>
export type ProductRegistry = z.infer<typeof ProductRegistrySchema>["products"][number]
export type Product = z.infer<typeof ProductSchema>
export type Report = z.infer<typeof ReportSchema>
export type Team = z.infer<typeof TeamSchema>
export type AiReviewer = z.infer<typeof AiReviewerSchema>
export type Member = Team["members"][number]
export type Plan = z.infer<typeof PlanSchema>
export type Assignment = Plan["assignments"][number]
export type PlanStage = (typeof PLAN_STAGES)[number]
