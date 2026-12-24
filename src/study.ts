import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join, posix, resolve } from "node:path"
import { parse as parseYaml } from "yaml"
import type { ZodType } from "zod"

import type { Kind } from "./generated/metamodel.ts"
import { IssueLog } from "./issues.ts"
import { sha256 } from "./hash.ts"
import { forEachObject } from "./metamodel.ts"
import {
  DatasetSchema,
  HypothesisSchema,
  InnovationSchema,
  ManifestSchema,
  PlanSchema,
  ProductRegistrySchema,
  ProductSchema,
  QuestionSchema,
  ReportSchema,
  RuleSchema,
  SourceSchema,
  StudySchema,
  SUPPORTED_MAJOR,
  TeamSchema,
  type Dataset,
  type Hypothesis,
  type Innovation,
  type Manifest,
  type Plan,
  type Product,
  type ProductRegistry,
  type Question,
  type Report,
  type Rule,
  type Source,
  type StudyConfig,
  type Team,
} from "./schema.ts"

/** Where the team file is looked for when `STUDY.yaml` does not name one. */
export const DEFAULT_TEAM_FILE = "TEAM.yaml"
export const PLAN_FILE = "PLAN.yaml"

export type { Kind }

/** An object file read from the study: its parsed content, where it is and the hash of its bytes. */
export interface Loaded<T> {
  id: string
  /** Path relative to the study root, with forward slashes. */
  file: string
  /** Directory of the object relative to the study root (the file's own directory). */
  dir: string
  sha256: string
  data: T
}

export interface ProductObject {
  id: string
  /** The entry in `products/products.yaml`, the declared lineage. */
  declared?: ProductRegistry
  /** The envelope `products/<ID>/product.json`; missing when the product has not been built. */
  envelope?: Loaded<Product>
}

export interface SectionObject {
  id: string
  file: string
  section: Report["sections"][number]
}

export interface DatasetObject extends Loaded<Dataset> {
  manifest?: Manifest
}

/** Everything read from a study directory. `issues` holds what went wrong while reading. */
export interface Study {
  root: string
  config?: Loaded<StudyConfig>
  sources: Loaded<Source>[]
  hypotheses: Loaded<Hypothesis>[]
  innovations: Loaded<Innovation>[]
  questions: Loaded<Question>[]
  datasets: DatasetObject[]
  rules: Loaded<Rule>[]
  products: ProductObject[]
  report?: Loaded<Report>
  sections: SectionObject[]
  /** The team the study's actors belong to. `file` is relative to the study root and may lead out of it when several studies share the team. */
  team?: Loaded<Team>
  /** The team file, relative to the root, when it exists; set even when the file cannot be read, so the commands can say so. */
  teamFile?: string
  /** Who is assigned which stage of which hypothesis (`PLAN.yaml`). */
  plan?: Loaded<Plan>
  issues: IssueLog
}

/** Where an ID or rule name points. */
export interface Registered {
  kind: Kind
  id: string
  file: string
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function listDir(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir).sort(cmp) : []
}

function isDir(path: string): boolean {
  return existsSync(path) && statSync(path).isDirectory()
}

/** Reads one file and parses it as YAML or JSON, then checks it against the schema. Problems become E-SCHEMA issues. */
function readObject<T>(study: Study, rel: string, schema: ZodType<T>, id = ""): Loaded<T> | undefined {
  const path = join(study.root, rel)
  const bytes = readFileSync(path)
  let raw: unknown
  try {
    raw = rel.endsWith(".json") ? JSON.parse(bytes.toString("utf8")) : parseYaml(bytes.toString("utf8"))
  } catch (error) {
    study.issues.add("E-SCHEMA", id, rel, `cannot parse the file: ${(error as Error).message.split("\n")[0]}`)
    return undefined
  }
  const result = schema.safeParse(raw)
  if (!result.success) {
    for (const issue of result.error.issues) study.issues.add("E-SCHEMA", id, rel, `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    return undefined
  }
  return { id, file: rel, dir: posix.dirname(rel), sha256: sha256(bytes), data: result.data }
}

/** Reads a study directory. Never throws for a malformed study: it records the problem in `issues` and carries on with what it can read. */
export function loadStudy(dir: string): Study {
  const root = resolve(dir)
  const study: Study = { root, sources: [], hypotheses: [], innovations: [], questions: [], datasets: [], rules: [], products: [], sections: [], issues: new IssueLog() }

  if (!isDir(root)) {
    study.issues.add("E-SCHEMA", "", ".", `'${dir}' is not a directory`)
    return study
  }

  if (!existsSync(join(root, "STUDY.yaml"))) study.issues.add("E-SCHEMA", "", "STUDY.yaml", "STUDY.yaml is missing; this is not a study root")
  else {
    study.config = readObject(study, "STUDY.yaml", StudySchema)
    const major = study.config?.data.schema_version.split(".")[0]
    if (study.config && major !== SUPPORTED_MAJOR)
      study.issues.add("E-SCHEMA", "", "STUDY.yaml", `schema_version ${study.config.data.schema_version} is not supported; this version reads ${SUPPORTED_MAJOR}.x`)
  }

  loadTeam(study)
  if (existsSync(join(root, PLAN_FILE))) study.plan = readObject(study, PLAN_FILE, PlanSchema)

  const seen = new Map<string, string>()
  /** Keeps the first object with an ID and reports every later one as a duplicate. */
  const claim = (id: string, file: string): boolean => {
    const first = seen.get(id)
    if (first !== undefined) {
      study.issues.add("E-ID-DUP", id, file, `ID ${id} is already used by ${first}`)
      return false
    }
    seen.set(id, file)
    return true
  }

  for (const name of listDir(join(root, "sources"))) {
    const rel = `sources/${name}/source.yaml`
    if (!existsSync(join(root, rel))) continue
    const object = readObject(study, rel, SourceSchema, name)
    if (!object) continue
    object.id = object.data.id
    if (object.id !== name) study.issues.add("E-SCHEMA", object.id, rel, `the directory is named ${name} but the ID is ${object.id}`)
    if (claim(object.id, rel)) study.sources.push(object)
  }

  for (const name of listDir(join(root, "hypotheses"))) {
    if (!name.endsWith(".yaml")) continue
    const rel = `hypotheses/${name}`
    const object = readObject(study, rel, HypothesisSchema, name.replace(/\.yaml$/, ""))
    if (!object) continue
    object.id = object.data.id
    if (claim(object.id, rel)) study.hypotheses.push(object)
  }

  for (const name of listDir(join(root, "innovations"))) {
    if (!name.endsWith(".yaml")) continue
    const rel = `innovations/${name}`
    const object = readObject(study, rel, InnovationSchema, name.replace(/\.yaml$/, ""))
    if (!object) continue
    object.id = object.data.id
    if (object.id !== name.replace(/\.yaml$/, "")) study.issues.add("E-SCHEMA", object.id, rel, `the file is named ${name} but the ID is ${object.id}`)
    if (claim(object.id, rel)) study.innovations.push(object)
  }

  for (const name of listDir(join(root, "questions"))) {
    if (!name.endsWith(".yaml")) continue
    const rel = `questions/${name}`
    const object = readObject(study, rel, QuestionSchema, name.replace(/\.yaml$/, ""))
    if (!object) continue
    object.id = object.data.id
    if (object.id !== name.replace(/\.yaml$/, "")) study.issues.add("E-SCHEMA", object.id, rel, `the file is named ${name} but the ID is ${object.id}`)
    if (claim(object.id, rel)) study.questions.push(object)
  }

  for (const name of listDir(join(root, "data"))) {
    const rel = `data/${name}/dataset.yaml`
    if (!existsSync(join(root, rel))) continue
    const object = readObject(study, rel, DatasetSchema, name)
    if (!object) continue
    object.id = object.data.id
    if (object.id !== name) study.issues.add("E-SCHEMA", object.id, rel, `the directory is named ${name} but the ID is ${object.id}`)
    const dataset: DatasetObject = object
    const manifestRel = posix.join(object.dir, object.data.manifest)
    if (existsSync(join(root, manifestRel))) dataset.manifest = readObject(study, manifestRel, ManifestSchema, object.id)?.data
    else study.issues.add("E-SCHEMA", object.id, rel, `the manifest ${manifestRel} is missing`)
    if (claim(object.id, rel)) study.datasets.push(dataset)
  }

  for (const name of listDir(join(root, "rules"))) {
    if (!name.endsWith(".yaml")) continue
    const rel = `rules/${name}`
    const object = readObject(study, rel, RuleSchema, name.replace(/\.yaml$/, ""))
    if (!object) continue
    object.id = object.data.name
    if (object.id !== name.replace(/\.yaml$/, "")) study.issues.add("E-SCHEMA", object.id, rel, `the file is named ${name} but the rule name is ${object.id}`)
    if (claim(object.id, rel)) study.rules.push(object)
  }

  loadProducts(study, claim)

  if (existsSync(join(root, "presentation/report.yaml"))) {
    study.report = readObject(study, "presentation/report.yaml", ReportSchema)
    for (const section of study.report?.data.sections ?? []) {
      if (claim(section.id, "presentation/report.yaml")) study.sections.push({ id: section.id, file: "presentation/report.yaml", section })
    }
  }

  return study
}

/** Reads the team named in `STUDY.yaml`, or `TEAM.yaml` in the study root. A named file that is missing is E-TEAM; a study with no team at all is E-NO-TEAM (see `checkTeam`). */
function loadTeam(study: Study): void {
  const named = study.config?.data.team
  const rel = posix.normalize((named ?? DEFAULT_TEAM_FILE).replace(/\\/g, "/"))
  if (!existsSync(join(study.root, rel))) {
    if (named !== undefined) study.issues.add("E-TEAM", "", "STUDY.yaml", `the team file ${rel} named in \`team\` does not exist`)
    return
  }
  study.teamFile = rel
  study.team = readObject(study, rel, TeamSchema)
}

function loadProducts(study: Study, claim: (id: string, file: string) => boolean): void {
  const registryRel = "products/products.yaml"
  const byId = new Map<string, ProductObject>()
  if (existsSync(join(study.root, registryRel))) {
    const registry = readObject(study, registryRel, ProductRegistrySchema)
    for (const entry of registry?.data.products ?? []) {
      if (!/^P-\d{3,}$/.test(entry.id)) {
        study.issues.add("E-SCHEMA", entry.id, registryRel, `product ID ${entry.id} must look like P-001`)
        continue
      }
      if (!claim(entry.id, registryRel)) continue
      byId.set(entry.id, { id: entry.id, declared: entry })
    }
  }
  for (const name of listDir(join(study.root, "products"))) {
    const rel = `products/${name}/product.json`
    if (!existsSync(join(study.root, rel))) continue
    const envelope = readObject(study, rel, ProductSchema, name)
    if (!envelope) continue
    envelope.id = envelope.data.id
    if (envelope.id !== name) study.issues.add("E-SCHEMA", envelope.id, rel, `the directory is named ${name} but the ID is ${envelope.id}`)
    const product = byId.get(envelope.id)
    if (!product) {
      study.issues.add("E-SCHEMA", envelope.id, rel, `${envelope.id} is not listed in ${registryRel}`)
      continue
    }
    product.envelope = envelope
  }
  study.products = [...byId.values()].sort((a, b) => cmp(a.id, b.id))
}

/** Every ID in the study (and every rule name) with its kind and file. */
export function registeredObjects(study: Study): Map<string, Registered> {
  const map = new Map<string, Registered>()
  forEachObject(study, (kind, object, file) => map.set(object.id, { kind, id: object.id, file }))
  return map
}
