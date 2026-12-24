import { existsSync, readFileSync } from "node:fs"
import { join, posix } from "node:path"

import { readTable, type CsvTable } from "./csv.ts"
import { verdictDisagreement } from "./decision-rule.ts"
import { collectEdges, splitRuleRef, type Edge } from "./edges.ts"
import { isRetired, linkTargets } from "./metamodel.ts"
import { dirSha256, frozenRuleHash, ruleContentHash, sha256 } from "./hash.ts"
import { frozenHistory, rewritten, unfrozen } from "./rule-history.ts"
import type { Issue, IssueLog } from "./issues.ts"
import { assessmentProblems, hasInnovation, innovationGaps, requiresInnovation } from "./innovation.ts"
import { CHART_INTENTS, CHART_TYPES, PRODUCT_KINDS, type Hypothesis, type Product } from "./schema.ts"
import { loadStudy, registeredObjects, type Loaded, type ProductObject, type Registered, type Study } from "./study.ts"
import { checkAssigned, checkPlan, checkTeam } from "./team.ts"
import { CELL_RE, findBareNumber, textBlocks } from "./text.ts"

export const VERDICT_STATUSES = ["untested", "inconclusive", "supported", "refuted", "mixed", "not_supported"] as const
/** Verdicts that claim something, so they must cite evidence. */
const NEEDS_EVIDENCE = new Set(["supported", "refuted", "mixed", "not_supported"])
/** Verdicts that rely on the products being sound; citing a partial or stale product for them gives W-EVIDENCE-PARTIAL. */
const RELIES_ON_PRODUCTS = new Set(["supported", "refuted"])

/** Outputs each product kind must have. */
const REQUIRED_OUTPUTS: Record<string, string[]> = {
  stat: ["data"],
  table: ["data"],
  // A chart also needs a drawn `chart` output, unless it declares `charts` that a viewer draws from the data.
  chart: ["data"],
  matrix: ["data"],
  text: ["text"],
}
/** Kinds whose rows are addressed by a key. */
const KEYED_KINDS = new Set(["table", "matrix", "stat"])
/** Kinds whose data columns are described by `columns`. */
const COLUMN_KINDS = new Set(["table", "chart", "matrix"])

export interface StaleProduct {
  id: string
  reason: string
}

export interface Validation {
  study: Study
  edges: Edge[]
  stale: StaleProduct[]
  /** All issues, sorted by code and ID. */
  issues: Issue[]
}

export function hasErrors(issues: readonly Issue[]): boolean {
  return issues.some((i) => i.severity === "error")
}

const normalise = (text: string) => text.replace(/\s+/g, " ").trim()

function readText(study: Study, rel: string): string | undefined {
  const path = join(study.root, rel)
  return existsSync(path) ? readFileSync(path, "utf8") : undefined
}

function fileHash(study: Study, rel: string): string | undefined {
  const path = join(study.root, rel)
  return existsSync(path) ? sha256(readFileSync(path)) : undefined
}

/** Why a product no longer matches the data and rules it was built from. Empty when it is fresh or has not been built. */
export function staleReasons(study: Study, product: ProductObject): string[] {
  const envelope = product.envelope?.data
  if (!envelope) return []
  const reasons: string[] = []

  for (const input of envelope.inputs) {
    const dataset = study.datasets.find((d) => d.id === input.ref)
    if (dataset?.manifest && dataset.manifest.dir_sha256 !== input.sha256) reasons.push(`data ${input.ref} changed`)
  }
  const changedRules = new Set<string>()
  for (const recorded of envelope.rules) {
    const rule = study.rules.find((r) => r.id === recorded.name)
    if (!rule) continue
    if (rule.data.version !== recorded.version) reasons.push(`rule ${recorded.name} changed ${recorded.version} -> ${rule.data.version}`)
    else if (ruleContentHash(rule.data) !== recorded.sha256) {
      // Earlier versions of the CLI recorded a hash that covered the whole rule file. A hash that is still the hash of the unchanged file was written that way: say so, never accept it silently.
      if (recorded.sha256 === rule.sha256) reasons.push(`rule ${recorded.name}: the recorded hash uses the old whole-file hash scheme; run \`paperflow seal ${product.id}\` to record the current one`)
      else reasons.push(`rule ${recorded.name} changed without a version bump`)
    } else continue
    changedRules.add(recorded.name)
  }
  if (product.declared) {
    for (const ref of product.declared.rules) {
      const { name, version } = splitRuleRef(ref)
      const rule = study.rules.find((r) => r.id === name)
      if (rule && !changedRules.has(name) && version !== undefined && rule.data.version !== version) reasons.push(`rule ${name} is now version ${rule.data.version}, declared ${version}`)
    }
    const declaredInputs = [...product.declared.inputs].sort().join(",")
    const recordedInputs = envelope.inputs
      .map((i) => i.ref)
      .sort()
      .join(",")
    if (declaredInputs !== recordedInputs) reasons.push("declared inputs differ from the inputs recorded in the envelope")
  }
  return [...new Set(reasons)].sort()
}

/** Reads the `data` output of a product as a table, or undefined when it has none or the file is missing. */
function dataTable(study: Study, product: Loaded<Product>): CsvTable | undefined {
  const output = product.data.outputs.find((o) => o.role === "data")
  if (!output) return undefined
  const text = readText(study, posix.join(product.dir, output.path))
  return text === undefined ? undefined : readTable(text)
}

const keyOf = (row: Record<string, string>, key: readonly string[]) => key.map((k) => row[k] ?? "").join("|")

export function validateStudy(dir: string): Validation {
  const study = loadStudy(dir)
  const log = study.issues
  const reg = registeredObjects(study)
  const edges = collectEdges(study)

  checkReferences(study, log, reg, edges)
  checkSources(study, log, edges)
  checkInnovations(study, log)
  checkQuestions(study, log)
  checkDatasets(study, log)
  const stale = checkProducts(study, log, edges)
  checkHypotheses(study, log, stale)
  checkReport(study, log)
  checkTeam(study, log)
  checkPlan(study, log)
  checkAssigned(study, log, new Set(stale.map((s) => s.id)))

  return { study, edges, stale, issues: log.sorted() }
}

function checkReferences(study: Study, log: IssueLog, reg: Map<string, Registered>, edges: readonly Edge[]): void {
  for (const edge of edges) {
    const target = reg.get(edge.to)
    if (!target) log.add("E-REF", edge.from, edge.file, `${edge.from} refers to ${edge.to} (${edge.rel}), which does not exist`)
    else if (target.kind !== edge.expects) log.add("E-REF-KIND", edge.from, edge.file, `${edge.from} refers to ${edge.to} (${edge.rel}), which is a ${target.kind}; this field takes a ${edge.expects}`)
  }
}

function checkSources(study: Study, log: IssueLog, edges: readonly Edge[]): void {
  const usedAsEvidence = new Set(edges.filter((e) => e.rel === "basis" || e.rel === "cite" || e.rel === "prior-work").map((e) => e.to))
  const used = new Set(edges.filter((e) => e.expects === "source").map((e) => e.to))

  for (const source of study.sources) {
    const s = source.data
    const dir = source.dir

    if (s.copy) {
      const copyHash = fileHash(study, posix.join(dir, s.copy.file))
      if (copyHash === undefined) log.add("E-HASH-SRC", source.id, source.file, `the copy ${s.copy.file} is missing`)
      else if (copyHash !== s.copy.sha256) log.add("E-HASH-SRC", source.id, source.file, `the copy ${s.copy.file} does not match the recorded hash`)
      if (s.copy.text !== undefined) {
        const textHash = fileHash(study, posix.join(dir, s.copy.text))
        if (textHash === undefined) log.add("E-HASH-SRC", source.id, source.file, `the text ${s.copy.text} is missing`)
        else if (s.copy.text_sha256 !== undefined && textHash !== s.copy.text_sha256) log.add("E-HASH-SRC", source.id, source.file, `the text ${s.copy.text} does not match the recorded hash`)
      }
    }

    if (s.type === "web") {
      if (!s.url || !s.accessed) log.add("E-SRC-WEB", source.id, source.file, "a web source needs both `url` and `accessed`")
      if (!s.copy) log.add("W-SRC-LINK-ONLY", source.id, source.file, "the source has no stored copy, so its quotes cannot be checked and it cannot be verified")
    }

    if (s.verified?.status === "verified") {
      if (!s.verified.by) log.add("E-BY-MISSING", source.id, source.file, "`verified.by` is missing: record the member ID of whoever verified the source")
      if (!s.copy) log.add("E-VERIFIED", source.id, source.file, "a source with no stored copy cannot be `verified`")
    } else if (usedAsEvidence.has(source.id)) {
      log.add("W-UNVERIFIED", source.id, source.file, "the source is used as evidence but is not verified")
    }

    if (!isRetired("source", source) && !used.has(source.id)) log.add("W-ORPHAN-S", source.id, source.file, "no object uses this source")
  }

  for (const hypothesis of study.hypotheses) {
    for (const basis of hypothesis.data.basis) {
      if (basis.quote === undefined) continue
      const source = study.sources.find((s) => s.id === basis.source)
      if (!source?.data.copy?.text) continue
      const text = readText(study, posix.join(source.dir, source.data.copy.text))
      if (text !== undefined && !normalise(text).includes(normalise(basis.quote))) {
        log.add("E-QUOTE", hypothesis.id, hypothesis.file, `the quote from ${basis.source} is not in ${source.data.copy.text}`)
      }
    }
  }
}

function checkDatasets(study: Study, log: IssueLog): void {
  for (const dataset of study.datasets) {
    const manifest = dataset.manifest
    if (manifest) {
      const manifestRel = posix.join(dataset.dir, dataset.data.manifest)
      const external = dataset.data.raw.storage === "external"
      for (const entry of manifest.files) {
        const actual = fileHash(study, posix.join(dataset.dir, entry.path))
        // A file kept in external storage may not be on this machine; `verify --offline` reports it as not checked.
        if (actual === undefined) {
          if (!external) log.add("E-HASH-DATA", dataset.id, manifestRel, `${entry.path} is listed in the manifest but is missing`)
        } else if (actual !== entry.sha256) log.add("E-HASH-DATA", dataset.id, manifestRel, `${entry.path} does not match the hash in the manifest`)
      }
      if (dirSha256(manifest.files) !== manifest.dir_sha256) log.add("E-HASH-DATA", dataset.id, manifestRel, "dir_sha256 does not match the file list of the manifest")
    }
    // A dataset is used when a question needs it or another dataset is derived from it.
    const used = study.questions.some((q) => q.data.data_needs.includes(dataset.id)) || study.datasets.some((d) => d.data.derived_from.includes(dataset.id))
    if (!isRetired("dataset", dataset) && !used) log.add("W-ORPHAN-D", dataset.id, dataset.file, "no question needs this dataset and no dataset is derived from it")
    if (derivesFromItself(study, dataset.id)) log.add("E-DERIVE-CYCLE", dataset.id, dataset.file, "the dataset is derived from itself, directly or through other datasets")
  }
}

/** True when following `derived_from` from the dataset leads back to it. */
function derivesFromItself(study: Study, id: string): boolean {
  const seen = new Set<string>()
  const stack = [...(study.datasets.find((d) => d.id === id)?.data.derived_from ?? [])]
  while (stack.length > 0) {
    const next = stack.pop()!
    if (next === id) return true
    if (seen.has(next)) continue
    seen.add(next)
    stack.push(...(study.datasets.find((d) => d.id === next)?.data.derived_from ?? []))
  }
  return false
}

/** The questions a product answers, from its declared lineage and its envelope. */
const answeredBy = (product: ProductObject): string[] => linkTargets("product", "answers", product)

/** Research starts from something that has not been done: each hypothesis needs an established innovation, or a recorded waiver. */
function checkInnovations(study: Study, log: IssueLog): void {
  for (const i of study.innovations) {
    for (const problem of assessmentProblems(i.data)) log.add("E-INNOVATION", i.id, i.file, problem)
    if (isRetired("innovation", i)) continue
    const gaps = innovationGaps(i.data)
    if (gaps.length > 0) log.add("W-INNOVATION-OPEN", i.id, i.file, `the innovation is not established: ${gaps.join("; ")}`)
  }
  for (const h of study.hypotheses) {
    if (isRetired("hypothesis", h) || hasInnovation(study, h.id)) continue
    const waiver = h.data.innovation_waiver
    if (waiver) log.add("W-INNOVATION-WAIVED", h.id, h.file, `researched without an established innovation (waived by ${waiver.by} on ${waiver.date}): ${waiver.reason}`)
    else if (h.data.decision_rule?.frozen_sha256 === undefined)
      log.add("W-NO-INNOVATION", h.id, h.file, "the hypothesis has no established innovation; establish one before freezing the decision rule")
    else if (requiresInnovation(study)) log.add("E-NO-INNOVATION", h.id, h.file, "the decision rule is frozen but the hypothesis has no established innovation and no `innovation_waiver`")
  }
}

/** Questions are what a hypothesis is split into, so each hypothesis needs some, and each question needs its own data and a product that answers it. */
function checkQuestions(study: Study, log: IssueLog): void {
  const active = study.questions.filter((q) => !isRetired("question", q))
  for (const h of study.hypotheses) {
    if (isRetired("hypothesis", h)) continue
    if (!active.some((q) => q.data.hypothesis === h.id)) log.add("W-NO-QUESTION", h.id, h.file, "the hypothesis is not split into any question")
  }
  for (const q of active) {
    if (q.data.data_needs.length === 0) log.add("W-Q-NO-DATA", q.id, q.file, "the question needs no dataset")
    if (!study.products.some((p) => answeredBy(p).includes(q.id))) log.add("W-Q-NO-PRODUCT", q.id, q.file, "no product answers this question")
  }
}

/** Checks every product and returns the stale ones. */
function checkProducts(study: Study, log: IssueLog, edges: readonly Edge[]): StaleProduct[] {
  const presented = new Set(edges.filter((e) => e.rel === "uses").map((e) => e.to))
  const stale: StaleProduct[] = []

  for (const product of study.products) {
    const envelope = product.envelope
    if (!envelope) continue
    const p = envelope.data

    if (product.declared && product.declared.kind !== p.kind) log.add("E-SCHEMA", product.id, envelope.file, `kind is ${p.kind} here but ${product.declared.kind} in products/products.yaml`)
    if (p.limits.length === 0 && presented.has(product.id)) log.add("E-LIMITS", product.id, envelope.file, "the product has no `limits` but a report section uses it")
    if (p.status !== "ok" && p.status_note.trim() === "") log.add("E-STATUS-NOTE", product.id, envelope.file, `status is ${p.status} but \`status_note\` is empty`)
    if (p.tests.length === 0 && p.purpose !== "context" && !isRetired("product", product))
      log.add("W-ORPHAN-P", product.id, envelope.file, "the product tests no hypothesis and is not `purpose: context`")

    checkOutputs(study, log, envelope)
    checkTable(study, log, envelope)
    checkCharts(study, log, envelope)

    const reasons = staleReasons(study, product)
    if (reasons.length > 0) {
      stale.push({ id: product.id, reason: reasons.join("; ") })
      log.add("W-STALE", product.id, envelope.file, `the product is stale: ${reasons.join("; ")}`)
    }
  }
  return stale.sort((a, b) => (a.id < b.id ? -1 : 1))
}

function checkOutputs(study: Study, log: IssueLog, envelope: Loaded<Product>): void {
  const p = envelope.data
  const required = REQUIRED_OUTPUTS[p.kind]
  if (!required) log.add("E-KIND", envelope.id, envelope.file, `kind ${p.kind} is not one of ${PRODUCT_KINDS.join(", ")}`)
  else {
    for (const role of required) if (!p.outputs.some((o) => o.role === role)) log.add("E-KIND", envelope.id, envelope.file, `a ${p.kind} product needs an output with role ${role}`)
    if (p.kind === "chart" && !p.outputs.some((o) => o.role === "chart") && (p.charts ?? []).length === 0)
      log.add("E-KIND", envelope.id, envelope.file, "a chart product needs an output with role chart or at least one entry in `charts`")
  }
  for (const output of p.outputs) {
    const actual = fileHash(study, posix.join(envelope.dir, output.path))
    if (actual === undefined) log.add("E-HASH-OUT", envelope.id, envelope.file, `the output ${output.path} is missing`)
    else if (actual !== output.sha256) log.add("E-HASH-OUT", envelope.id, envelope.file, `the output ${output.path} does not match the recorded hash`)
  }
}

function checkTable(study: Study, log: IssueLog, envelope: Loaded<Product>): void {
  const p = envelope.data
  if (COLUMN_KINDS.has(p.kind) && (p.columns === undefined || p.columns.length === 0)) log.add("E-COLUMNS", envelope.id, envelope.file, `a ${p.kind} product needs \`columns\``)
  if (KEYED_KINDS.has(p.kind) && (p.key === undefined || p.key.length === 0)) log.add("E-KEY", envelope.id, envelope.file, `a ${p.kind} product needs a \`key\``)

  const names = (p.columns ?? []).map((c) => c.name)
  for (const k of p.key ?? []) if (names.length > 0 && !names.includes(k)) log.add("E-KEY", envelope.id, envelope.file, `key column ${k} is not in \`columns\``)

  const table = dataTable(study, envelope)
  if (!table) return
  if (names.length > 0) {
    const missing = names.filter((n) => !table.header.includes(n))
    const extra = table.header.filter((h) => !names.includes(h))
    if (missing.length > 0 || extra.length > 0) {
      log.add(
        "E-COLUMNS",
        envelope.id,
        envelope.file,
        `the data columns do not match \`columns\`${missing.length > 0 ? `; missing: ${missing.join(", ")}` : ""}${extra.length > 0 ? `; not described: ${extra.join(", ")}` : ""}`,
      )
    }
  }
  const key = p.key ?? []
  if (key.length === 0 || key.some((k) => !table.header.includes(k))) return
  const seen = new Set<string>()
  for (const row of table.rows) {
    const value = keyOf(row, key)
    if (key.some((k) => /[|@}]/.test(row[k] ?? ""))) log.add("E-KEY", envelope.id, envelope.file, `key value ${value} contains one of | @ }`)
    if (seen.has(value)) log.add("E-KEY", envelope.id, envelope.file, `the key ${value} is not unique`)
    seen.add(value)
  }
}

const NUMERIC_TYPES = new Set(["int", "float"])

/**
 * Checks the `charts` of a product against its `columns` and its data (E-CHART). A chart may only name declared columns, measures must be numbers,
 * an interval needs both bounds and a name, a bar is read from zero, and a log axis needs positive values. Nothing is drawn here.
 */
function checkCharts(study: Study, log: IssueLog, envelope: Loaded<Product>): void {
  const p = envelope.data
  const charts = p.charts ?? []
  if (charts.length === 0) return
  const bad = (chart: string, message: string) => log.add("E-CHART", envelope.id, envelope.file, `chart ${chart}: ${message}`)
  if (!p.outputs.some((o) => o.role === "data")) log.add("E-CHART", envelope.id, envelope.file, "`charts` are drawn from the data table, but the product has no output with role data")
  const columns = new Map((p.columns ?? []).map((c) => [c.name, c]))
  const table = dataTable(study, envelope)
  const seen = new Set<string>()
  for (const chart of charts) {
    if (seen.has(chart.id)) bad(chart.id, "the id is used by another chart of this product")
    seen.add(chart.id)
    if (!(CHART_TYPES as readonly string[]).includes(chart.type)) bad(chart.id, `type ${chart.type} is not one of ${CHART_TYPES.join(", ")}`)
    if (chart.intent !== undefined && !(CHART_INTENTS as readonly string[]).includes(chart.intent)) bad(chart.id, `intent ${chart.intent} is not one of ${CHART_INTENTS.join(", ")}`)

    const known = (name: string, field: string): boolean => {
      if (columns.has(name)) return true
      bad(chart.id, `${field} names ${name}, which is not in \`columns\``)
      return false
    }
    const numeric = (name: string, field: string) => {
      if (known(name, field) && !NUMERIC_TYPES.has(columns.get(name)!.type)) bad(chart.id, `${field} ${name} is ${columns.get(name)!.type}; it must be int or float`)
    }
    const values = (name: string) =>
      table?.header.includes(name)
        ? table.rows
            .map((r) => r[name] ?? "")
            .filter((v) => v.trim() !== "")
            .map(Number)
        : []

    const xScale = chart.x.scale ?? "category"
    if (known(chart.x.column, "x")) {
      const type = columns.get(chart.x.column)!.type
      const allNumbers = table !== undefined && values(chart.x.column).every((v) => Number.isFinite(v))
      if (xScale !== "category" && !NUMERIC_TYPES.has(type) && type !== "date" && !allNumbers)
        bad(chart.id, `x ${chart.x.column} is ${type} and not every value is a number; a ${xScale} x axis needs int, float or date, or numbers in every cell`)
      if ((chart.type === "scatter" || chart.type === "bubble") && xScale === "category") bad(chart.id, `a ${chart.type} chart needs a linear or log x axis`)
      if (xScale === "log" && values(chart.x.column).some((v) => !(v > 0))) bad(chart.id, `x ${chart.x.column} has a value that is not positive, so it cannot go on a log axis`)
    }
    if (chart.series !== undefined) known(chart.series, "series")
    let usesY2 = false
    for (const y of chart.y) {
      numeric(y.column, "y")
      if (y.axis === "y2") usesY2 = true
      if ((y.low === undefined) !== (y.high === undefined)) bad(chart.id, `y ${y.column} needs both low and high, or neither`)
      if (y.low !== undefined) numeric(y.low, "low")
      if (y.high !== undefined) numeric(y.high, "high")
      const axis = y.axis === "y2" ? chart.axes?.y2 : chart.axes?.y
      if (axis?.scale === "log" && [y.column, y.low, y.high].some((c) => c !== undefined && values(c).some((v) => !(v > 0))))
        bad(chart.id, `y ${y.column} has a value that is not positive, so it cannot go on a log axis`)
    }
    if (chart.y.some((y) => y.low !== undefined) && !chart.interval?.trim()) bad(chart.id, "an interval is drawn, so `interval` must say what low and high are (for example 95% CI, bootstrap)")
    if (chart.type === "dumbbell" && chart.y.length !== 2) bad(chart.id, "a dumbbell chart joins exactly two y columns")
    if (chart.type === "bubble") {
      if (chart.size === undefined) bad(chart.id, "a bubble chart needs `size`")
      else numeric(chart.size, "size")
    }
    if (chart.type === "bar" && (chart.axes?.y?.zero === false || chart.axes?.y2?.zero === false)) bad(chart.id, "a bar is read from zero, so its axis cannot set `zero: false`")
    if (chart.type === "bar" && (chart.axes?.y?.scale === "log" || chart.axes?.y2?.scale === "log")) bad(chart.id, "a bar is read from zero, so its axis cannot be log")
    for (const ref of chart.references) if (ref.axis === "y2" && !usesY2) bad(chart.id, `the reference ${ref.label} is on y2, but no y column is`)
  }
}

function checkHypotheses(study: Study, log: IssueLog, stale: readonly StaleProduct[]): void {
  const staleIds = new Set(stale.map((s) => s.id))
  // As with the innovation gate, only a study from schema_version 1.1 on is held to this here: an older one may carry rules rewritten before
  // the history was read. `freeze` refuses such a rewrite in every study.
  const history = requiresInnovation(study) ? frozenHistory(study.root) : undefined

  for (const h of study.hypotheses) {
    const d = h.data
    const rule = d.decision_rule
    const states = history?.get(h.file) ?? []

    const lost = rule?.frozen_sha256 === undefined ? unfrozen(states) : undefined
    if (lost) log.add("E-RULE-FROZEN", h.id, h.file, lost)

    if (rule) {
      if (rule.frozen_sha256 === undefined) {
        if (d.lifecycle === "registered") log.add("E-RULE-FROZEN", h.id, h.file, "the hypothesis is registered but its decision rule has no `frozen_sha256`; run `paperflow freeze`")
      } else {
        if (frozenRuleHash(rule) !== rule.frozen_sha256)
          log.add("E-RULE-FROZEN", h.id, h.file, "the decision rule changed after it was frozen: bump `version`, add a `changes` entry and freeze it again")
        else if (rule.frozen_version !== undefined && rule.frozen_version !== rule.version)
          log.add("E-RULE-FROZEN", h.id, h.file, `\`frozen_version\` is ${rule.frozen_version} but the frozen rule is version ${rule.version}; do not edit \`frozen_version\` by hand`)
        if (d.changes.length === 0) log.add("E-RULE-FROZEN", h.id, h.file, "a frozen decision rule needs at least one `changes` entry")
        const earlier = frozenRuleHash(rule) === rule.frozen_sha256 ? rewritten(states, rule, d.changes) : undefined
        if (earlier) log.add("E-RULE-FROZEN", h.id, h.file, earlier)
        if (!rule.frozen_by) log.add("E-BY-MISSING", h.id, h.file, "`decision_rule.frozen_by` is missing: record the member ID of whoever froze the rule")
      }
      checkRuleTests(study, log, h)
    }

    if (d.verdict) checkVerdict(study, log, h, staleIds)
    else if (rule?.frozen_sha256 !== undefined) log.add("W-NO-VERDICT", h.id, h.file, "the decision rule is frozen but no verdict is recorded")

    if (!d.basis.some((b) => b.role === "counterexample" || b.role === "baseline")) log.add("W-NO-COUNTER", h.id, h.file, "`basis` has no counterexample or baseline source")

    if (rule) {
      const needs = new Set(study.questions.filter((q) => q.data.hypothesis === h.id).flatMap((q) => q.data.data_needs))
      for (const id of [...needs].sort()) {
        const collected = study.datasets.find((x) => x.id === id)?.data.collected_at
        if (collected && isLate(rule.frozen_at, collected)) log.add("W-RULE-LATE", h.id, h.file, `the rule was frozen (${rule.frozen_at}) after ${id} was collected (${collected})`)
      }
    }

    if (!isRetired("hypothesis", h)) {
      const built = d.expects.some((id) => study.products.find((p) => p.id === id)?.envelope !== undefined)
      if (!built) log.add("W-ORPHAN-H", h.id, h.file, d.expects.length === 0 ? "the hypothesis expects no product" : "none of the expected products has been built")
    }
  }
}

/** With dates only, the same day does not count as late. */
function isLate(frozen: string, collected: string): boolean {
  if (frozen.length === 10 || collected.length === 10) return frozen.slice(0, 10) > collected.slice(0, 10)
  return Date.parse(frozen) > Date.parse(collected)
}

function checkRuleTests(study: Study, log: IssueLog, h: Loaded<Hypothesis>): void {
  const rule = h.data.decision_rule
  if (!rule) return
  const ids = new Set<string>()
  const listed = new Set(rule.questions)
  for (const id of [...listed].sort()) {
    const owner = study.questions.find((q) => q.id === id)?.data.hypothesis
    if (owner !== undefined && owner !== h.id) log.add("E-RULE-TEST", h.id, h.file, `\`decision_rule.questions\` lists ${id}, which belongs to ${owner}`)
  }
  for (const q of study.questions) {
    if (q.data.hypothesis === h.id && !isRetired("question", q) && !listed.has(q.id))
      log.add("E-RULE-TEST", h.id, h.file, `\`decision_rule.questions\` does not list ${q.id}, a question of ${h.id}: add it, bump \`version\` and freeze the rule again`)
  }
  for (const test of rule.tests) {
    if (ids.has(test.id)) log.add("E-RULE-TEST", h.id, h.file, `test ${test.id} is defined twice`)
    ids.add(test.id)
    if (!listed.has(test.question)) log.add("E-RULE-TEST", h.id, h.file, `test ${test.id} belongs to question ${test.question}, which is not in \`decision_rule.questions\``)
    const product = study.products.find((p) => p.id === test.product)
    if (product && listed.has(test.question) && !answeredBy(product).includes(test.question)) log.add("E-RULE-TEST", h.id, h.file, `test ${test.id}: ${test.product} does not answer ${test.question}`)
    const columns = product?.envelope?.data.columns?.map((c) => c.name)
    if (!product) continue // a dangling product is reported as E-REF
    if (!columns) continue // not built yet, so there are no columns to check
    if (!columns.includes(test.field)) log.add("E-RULE-TEST", h.id, h.file, `test ${test.id}: ${test.product} has no column ${test.field}`)
    for (const key of Object.keys(test.where)) if (!columns.includes(key)) log.add("E-RULE-TEST", h.id, h.file, `test ${test.id}: ${test.product} has no column ${key} to select rows with`)
  }
  for (const id of [...listed].sort()) {
    if (study.questions.some((q) => q.id === id) && !rule.tests.some((t) => t.question === id)) log.add("W-Q-NO-TEST", h.id, h.file, `no test of the decision rule belongs to question ${id}`)
  }
  for (const [name, combine] of [
    ["support_if", rule.support_if],
    ["refute_if", rule.refute_if],
  ] as const) {
    for (const id of [...(combine?.all ?? []), ...(combine?.any ?? [])]) if (!ids.has(id)) log.add("E-RULE-TEST", h.id, h.file, `${name} refers to test ${id}, which is not defined`)
  }
}

function checkVerdict(study: Study, log: IssueLog, h: Loaded<Hypothesis>, staleIds: ReadonlySet<string>): void {
  const verdict = h.data.verdict
  if (!verdict) return
  const bad = (message: string) => log.add("E-VERDICT", h.id, h.file, message)

  const known = (VERDICT_STATUSES as readonly string[]).includes(verdict.status)
  if (!known) bad(`verdict status ${verdict.status} is not one of ${VERDICT_STATUSES.join(", ")}`)
  if (verdict.reasons.trim() === "") bad("the verdict has no `reasons`")
  if (!verdict.judged_by) bad("the verdict has no `judged_by` (the member ID of whoever judged)")
  if (known && NEEDS_EVIDENCE.has(verdict.status) && verdict.evidence.length === 0) bad(`a ${verdict.status} verdict must cite evidence`)
  checkAgainstRule(study, log, h)

  const products = new Map(study.products.map((p) => [p.id, p]))
  for (const id of verdict.evidence) {
    const product = products.get(id)
    if (!product) continue // a missing or non-product ID is reported as E-REF or E-REF-KIND
    if (isRetired("product", product) && !isRetired("hypothesis", h)) {
      log.add("E-EVIDENCE-RETIRED", h.id, h.file, `the verdict cites ${id}, which is retired: judge the hypothesis again on products that are not retired and update \`judged_at\``)
      continue
    }
    if (RELIES_ON_PRODUCTS.has(verdict.status) && product.envelope && (product.envelope.data.status !== "ok" || staleIds.has(id))) {
      log.add("W-EVIDENCE-PARTIAL", h.id, h.file, `a ${verdict.status} verdict cites ${id}, which is ${product.envelope.data.status !== "ok" ? product.envelope.data.status : "stale"}`)
    }
  }
}

/** Warns when the recorded verdict and the decision rule disagree. A product that is not `ok` gives no value. */
function checkAgainstRule(study: Study, log: IssueLog, h: Loaded<Hypothesis>): void {
  const { decision_rule: rule, verdict } = h.data
  if (!rule || !verdict || isRetired("hypothesis", h)) return
  const problem = verdictDisagreement(rule, verdict.status, (id) => {
    const envelope = study.products.find((p) => p.id === id)?.envelope
    return envelope?.data.status === "ok" ? dataTable(study, envelope) : undefined
  })
  if (problem) log.add("W-VERDICT-RULE", h.id, h.file, problem)
}

function checkReport(study: Study, log: IssueLog): void {
  const products = new Map(study.products.map((p) => [p.id, p]))
  const tables = new Map<string, CsvTable | undefined>()
  const tableOf = (id: string) => {
    if (!tables.has(id)) {
      const envelope = products.get(id)?.envelope
      tables.set(id, envelope ? dataTable(study, envelope) : undefined)
    }
    return tables.get(id)
  }

  for (const entry of study.sections) {
    const section = entry.section
    if (!isRetired("section", entry) && linkTargets("section", "answers", entry).length === 0 && linkTargets("section", "uses", entry).length === 0)
      log.add("W-UNUSED-SECTION", entry.id, entry.file, "the section answers no hypothesis and uses no product")

    for (const block of section.blocks) {
      if (block.chart === undefined) continue
      const envelope = block.product !== undefined ? products.get(block.product)?.envelope : undefined
      if (block.product === undefined) log.add("E-CHART", entry.id, entry.file, `the block names chart ${block.chart} but no product`)
      else if (envelope && !(envelope.data.charts ?? []).some((c) => c.id === block.chart)) log.add("E-CHART", entry.id, entry.file, `${block.product} declares no chart ${block.chart}`)
    }

    const prose: { file: string; text: string }[] = []
    if (section.opening !== undefined) prose.push({ file: entry.file, text: section.opening })
    for (const block of textBlocks(study, entry)) {
      if (block.body === undefined) log.add("E-REF", entry.id, entry.file, `the text block ${block.file}#${block.anchor} was not found`)
      else prose.push({ file: block.file, text: block.body })
    }

    for (const { file, text } of prose) {
      const number = findBareNumber(text)
      if (number !== undefined)
        log.add("E-NUMBER", entry.id, file, `bare number ${number} in text; write it as a {{cell:...}} reference or as {{literal: ...}}, or put a name that contains digits in a code span`)

      for (const m of text.matchAll(CELL_RE)) {
        const [, productId = "", key = "", column = ""] = m
        const product = products.get(productId)
        if (!product) {
          log.add("E-REF", entry.id, file, `the text refers to a cell of ${productId}, which does not exist`)
          continue
        }
        const envelope = product.envelope
        const table = tableOf(productId)
        if (!envelope || !table) {
          log.add("E-KEY", entry.id, file, `the text refers to a cell of ${productId}, which has no data table`)
          continue
        }
        const row = table.rows.find((r) => keyOf(r, envelope.data.key ?? []) === key)
        if (!row) log.add("E-KEY", entry.id, file, `${productId} has no row with key ${key}`)
        else if (!table.header.includes(column)) log.add("E-KEY", entry.id, file, `${productId} has no column ${column}`)
      }
    }
  }
}
