import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { isMap, parseDocument, stringify } from "yaml"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import { addToList, editYaml, insertAfter, listAt, locate, removeFromList, type Location, type Path } from "../edit.ts"
import { frozenRuleHash, sha256 } from "../hash.ts"
import { frozenHistory, rewritten } from "../rule-history.ts"
import { nextId } from "../ids.ts"
import { hasInnovation, requiresInnovation } from "../innovation.ts"
import { isRetired, retiredField } from "../metamodel.ts"
import type { Io } from "../io.ts"
import { BASIS_ROLES, INNOVATION_TYPES, memberId } from "../schema.ts"
import { loadStudy, registeredObjects, type Study } from "../study.ts"
import { localDate, localTimestamp } from "../time.ts"
import { actorRefusal } from "../team.ts"
import { validateStudy } from "../validate.ts"

const today = localDate
const json = (io: Io, value: unknown) => io.out(`${JSON.stringify(value, null, 2)}\n`)

export interface EditOptions {
  json?: boolean
  [key: string]: unknown
}

function openStudy(dir: string, io: Io): Study | undefined {
  const study = loadStudy(dir)
  if (!study.config) {
    io.err(`paperflow: '${dir}' is not a study root (run 'paperflow validate' for details)\n`)
    return undefined
  }
  return study
}

const readDoc = (study: Study) => (file: string) => parseDocument(readFileSync(join(study.root, file), "utf8"))
const usage = (io: Io, message: string): ExitCode => {
  io.err(`paperflow: ${message}\n`)
  return EXIT.USAGE
}

// ---------------------------------------------------------------- waive

const waiverOf = (by: string, reason: string) => ({ by, date: today(), reason })

/**
 * Records `innovation_waiver` in a hypothesis: the research goes ahead without an established innovation on purpose.
 * Unlike `freeze --without-innovation` it needs no decision rule, so the choice can be recorded when it is made.
 * A recorded waiver is never overwritten: it says who decided, when and why.
 */
export function waiveCommand(id: string, dir: string, options: EditOptions, io: Io): ExitCode {
  const by = String(options.by ?? "").trim()
  if (by === "") return usage(io, "--by <member> is required: record the member ID of whoever decided to waive the innovation")
  const reason = String(options.reason ?? "").trim()
  if (reason === "") return usage(io, "--reason <text> is required: why this research goes ahead without an innovation")
  const study = openStudy(dir, io)
  if (!study) return EXIT.FAILED
  const notMember = actorRefusal(study, by)
  if (notMember) return usage(io, notMember)
  const h = study.hypotheses.find((x) => x.id === id)
  if (!h) return usage(io, `there is no hypothesis '${id}' in this study`)
  if (isRetired("hypothesis", h)) return usage(io, `${id} is retired, so there is nothing to waive`)
  if (hasInnovation(study, id)) return usage(io, `${id} has an established innovation, so there is nothing to waive`)

  const recorded = h.data.innovation_waiver
  if (recorded && (recorded.by !== by || recorded.reason !== reason)) {
    io.err(`paperflow: ${id} was already waived by ${recorded.by} on ${recorded.date}; a recorded waiver is not overwritten\n`)
    return EXIT.FAILED
  }
  const waiver = recorded ?? waiverOf(by, reason)
  if (!recorded)
    editYaml(study.root, h.file, (doc) => {
      doc.set("innovation_waiver", doc.createNode(waiver))
      return true
    })
  if (options.json) json(io, { id, innovation_waiver: { by: waiver.by, date: waiver.date, reason: waiver.reason }, changed: !recorded })
  else io.out(recorded ? `${id} is already waived\n` : `waived the innovation of ${id}\n`)
  return EXIT.OK
}

// ---------------------------------------------------------------- freeze

/**
 * Freezes the decision rule of a hypothesis: writes `frozen_sha256`, `frozen_by` and `frozen_version`.
 * A rule that already has a hash is only frozen again when its content changed together with a higher `version` and a `changes` entry for that version;
 * then `frozen_at` is set to the time of the new freeze. With unchanged content, `frozen_by` is never overwritten.
 * The same holds against the committed versions of the file, so that deleting the freeze fields does not open the rule again.
 *
 * Freezing is where research starts, so the hypothesis needs an established innovation: for the first freeze of any study, and for every freeze of a study
 * that requires innovations. `--without-innovation <reason>` forces past it and records `innovation_waiver` in the hypothesis.
 */
export function freezeCommand(id: string, dir: string, options: EditOptions, io: Io): ExitCode {
  const by = String(options.by ?? "").trim()
  if (by === "") return usage(io, "--by <member> is required: record the member ID of whoever froze the rule")
  const study = openStudy(dir, io)
  if (!study) return EXIT.FAILED
  const notMember = actorRefusal(study, by)
  if (notMember) return usage(io, notMember)
  const h = study.hypotheses.find((x) => x.id === id)
  if (!h) return usage(io, `there is no hypothesis '${id}' in this study`)
  if (!h.data.decision_rule) return usage(io, `${id} has no decision_rule to freeze`)
  const reason = options.withoutInnovation === undefined ? undefined : String(options.withoutInnovation).trim()
  if (reason === "") return usage(io, "--without-innovation needs the reason why this research goes ahead without an innovation")
  if (reason !== undefined && hasInnovation(study, id)) return usage(io, `${id} has an established innovation, so there is nothing to waive; leave --without-innovation out`)

  let refusal: string | undefined
  const refuse = (message: string): false => {
    refusal = message
    return false
  }
  type Frozen = { hash: string; version: number; at: string; refrozen: boolean }

  const result = editYaml<Frozen>(study.root, h.file, (doc) => {
    const rule = doc.get("decision_rule", true)
    if (!isMap(rule)) throw new Error("decision_rule is not a map")
    const plain = () => (doc.toJS() as { decision_rule: Record<string, unknown> }).decision_rule
    const version = rule.get("version") as number
    const recorded = rule.get("frozen_sha256") as string | undefined
    const recordedBy = rule.get("frozen_by") as string | undefined
    const lastVersion = rule.get("frozen_version") as number | undefined
    let refrozen = false
    let changed = false

    if (recorded !== undefined) {
      if (frozenRuleHash(plain()) === recorded) {
        // Unchanged content: only record what is missing. The actor of an earlier freeze is never overwritten.
        if (recordedBy !== undefined && recordedBy !== by) {
          return refuse(
            `${id} was frozen by ${recordedBy} and its rule is unchanged, so \`frozen_by\` is not changed to ${by}. To record a new freeze, change the rule, bump \`version\`, add a \`changes\` entry for it and freeze again`,
          )
        }
        // The hash covers `version`, so the frozen version is known: a missing or wrong `frozen_version` is corrected to it.
        changed = recordedBy === undefined || lastVersion !== version
      } else {
        // Changed content: a new freeze needs a higher version and a `changes` entry for it.
        const changes = (doc.get("changes") as { toJSON: () => { version?: number }[] } | null)?.toJSON() ?? []
        if (lastVersion === undefined)
          return refuse(
            `the rule of ${id} changed, but \`frozen_version\` is not recorded, so the last frozen version is unknown. Restore the frozen rule and run \`paperflow freeze\` once to record it, then make the change again`,
          )
        if (!(version > lastVersion))
          return refuse(`the rule of ${id} changed, but \`decision_rule.version\` is ${version}, which is not higher than the last frozen version ${lastVersion}. Bump \`version\` first`)
        if (!changes.some((c) => c.version === version)) return refuse(`the rule of ${id} changed, but \`changes\` has no entry with \`version: ${version}\`. Add one that says what changed and why`)
        rule.set("frozen_at", localTimestamp())
        refrozen = true
        changed = true
      }
    } else changed = true

    const waive = reason !== undefined && !doc.has("innovation_waiver")
    const needed = recorded === undefined || (changed && requiresInnovation(study))
    if (needed && reason === undefined && !doc.has("innovation_waiver") && !hasInnovation(study, id))
      return refuse(
        `${id} has no established innovation: look for existing work, record what is new with \`paperflow new innovation --hypothesis ${id}\` and have it assessed (survey-innovation Skill), or, when a person decides to go ahead anyway, record why with \`paperflow waive ${id}\` or --without-innovation "<reason>"`,
      )
    if (waive) {
      doc.set("innovation_waiver", doc.createNode(waiverOf(by, reason!)))
      changed = true
    }

    if (!changed) return false
    // The file alone cannot show that the freeze fields were deleted: the committed versions can.
    const entries = (doc.get("changes") as { toJSON: () => { version?: number }[] } | null)?.toJSON() ?? []
    const earlier = rewritten(frozenHistory(study.root).get(h.file) ?? [], plain(), entries)
    if (earlier) return refuse(`${id}: ${earlier}`)
    const hash = frozenRuleHash(plain())
    insertAfter(doc, rule, "frozen_at", "frozen_sha256", hash)
    insertAfter(doc, rule, "frozen_sha256", "frozen_by", by)
    insertAfter(doc, rule, "frozen_by", "frozen_version", version)
    // A draft becomes registered when its rule is frozen; the registration date is the freeze date of the rule, so the result does not depend on today's date.
    if (doc.get("lifecycle") === "draft") {
      doc.set("lifecycle", "registered")
      if (doc.get("registered_at") === undefined) doc.set("registered_at", rule.get("frozen_at"))
    }
    return { hash, version, at: String(rule.get("frozen_at")), refrozen }
  })

  if (refusal !== undefined) {
    io.err(`paperflow: ${refusal}\n`)
    return EXIT.FAILED
  }
  const frozen = result === false ? undefined : result
  const rule = h.data.decision_rule
  const hash = frozen?.hash ?? rule.frozen_sha256
  const version = frozen?.version ?? rule.version
  const refrozen = frozen?.refrozen ?? false
  if (options.json) json(io, { id, frozen_sha256: hash, frozen_by: by, frozen_version: version, frozen_at: frozen?.at ?? rule.frozen_at, changed: frozen !== undefined, refrozen })
  else io.out(frozen ? `froze ${id} (version ${version}): ${hash}\n` : `${id} is already frozen with this hash\n`)
  return EXIT.OK
}

// ------------------------------------------------------------------ init

export function initCommand(dir: string, options: EditOptions, io: Io): ExitCode {
  const root = resolve(dir)
  if (existsSync(join(root, "STUDY.yaml"))) {
    io.err(`paperflow: ${join(root, "STUDY.yaml")} already exists; this folder is already a study\n`)
    return EXIT.FAILED
  }
  const name = String(options.name ?? basename(root))
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) return usage(io, `'${name}' is not a valid study name; use letters, digits, dots, dashes and underscores`)
  const title = options.title === undefined ? undefined : String(options.title)
  const language = String(options.language ?? "en")
  // Every study has a team. `--member` writes TEAM.yaml with its first member, who joins today; without it the team file is added by hand.
  const member = options.member === undefined ? undefined : String(options.member).trim()
  if (member !== undefined) {
    const valid = memberId.safeParse(member)
    if (!valid.success) return usage(io, `--member ${member} ${valid.error.issues[0]?.message ?? "is not a valid member ID"}`)
  }
  const memberName = options.memberName === undefined ? member : String(options.memberName).trim()
  if (member === undefined && options.memberName !== undefined) return usage(io, "--member-name needs --member")

  const files: Record<string, string> = {
    "STUDY.yaml": stringify({ name, ...(title ? { title } : {}), schema_version: "1.1", language, ...(options.purpose ? { purpose: String(options.purpose) } : {}) }, { lineWidth: 0 }),
    "products/products.yaml": "# Declared lineage only. Paperflow does not build products.\nproducts: []\n",
    "presentation/report.yaml": stringify({ title: title ?? name, language, sections: [] }, { lineWidth: 0 }),
    "presentation/text.md": "",
    "sources/.gitkeep": "",
    "hypotheses/.gitkeep": "",
    "innovations/.gitkeep": "",
    "data/.gitkeep": "",
    "rules/.gitkeep": "",
    ".gitignore": ".paperflow/\n",
    ...(member ? { "TEAM.yaml": stringify({ schema_version: "1.0", members: [{ id: member, name: memberName || member, from: today() }] }, { lineWidth: 0 }) } : {}),
  }
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    // An existing file (for example a .gitignore) is left alone.
    if (!existsSync(join(root, file))) writeFileSync(join(root, file), content)
  }
  if (options.json) json(io, { root, files: Object.keys(files) })
  else {
    io.out(`created the study '${name}' in ${root}\n`)
    if (!member && !existsSync(join(root, "TEAM.yaml"))) io.out("add TEAM.yaml with the members of the team (or run init with --member <id>): every actor of a study is a member\n")
  }
  return EXIT.OK
}

// ------------------------------------------------------------------- new

const CSL_TYPES: Record<string, string> = { paper: "article-journal", web: "webpage", dataset: "dataset", document: "document", standard: "standard", other: "document" }
const NEW_KINDS = ["source", "hypothesis", "innovation", "question", "dataset", "rule", "product", "section"] as const
const PRODUCT_KINDS = ["stat", "table", "chart", "matrix", "text"]

function writeNew(study: Study, file: string, content: string): void {
  const path = join(study.root, file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/** Allocates the next ID of a kind and writes a template that passes `validate`, to be filled in. Products get a registry entry only: the producer writes the envelope. */
export function newCommand(kind: string, dir: string, options: EditOptions, io: Io): ExitCode {
  if (!NEW_KINDS.includes(kind as (typeof NEW_KINDS)[number])) return usage(io, `unknown kind '${kind}'; use ${NEW_KINDS.join(", ")}`)
  const study = openStudy(dir, io)
  if (!study) return EXIT.FAILED
  const title = options.title === undefined ? undefined : String(options.title).trim()
  const need = (what: string, value: string | undefined): value is string => {
    if (value === undefined || value === "") {
      usage(io, `'new ${kind}' needs ${what}`)
      return false
    }
    return true
  }
  // A hypothesis or a question records who drafted it, and that is always a member of the team.
  const by = options.by === undefined ? "" : String(options.by).trim()
  if (kind === "hypothesis" || kind === "innovation" || kind === "question") {
    if (!need("--by <member>", by)) return EXIT.USAGE
    const notMember = actorRefusal(study, by)
    if (notMember) return usage(io, notMember)
  }
  const created: { id: string; files: string[] } = { id: "", files: [] }
  const yaml = (value: unknown) => stringify(value, { lineWidth: 0 })

  switch (kind) {
    case "source": {
      const type = String(options.type ?? "")
      if (!need("--title", title)) return EXIT.USAGE
      if (!Object.keys(CSL_TYPES).includes(type)) return usage(io, `'new source' needs --type: ${Object.keys(CSL_TYPES).join(", ")}`)
      const url = options.url === undefined ? undefined : String(options.url)
      if (type === "web" && !need("--url", url)) return EXIT.USAGE
      const id = nextId(study, "source")
      const file = `sources/${id}/source.yaml`
      writeNew(
        study,
        file,
        yaml({ id, schema_version: "1.0", type, status: "active", csl: { type: CSL_TYPES[type], title }, ...(url ? { url } : {}), ...(type === "web" ? { accessed: today() } : {}), tags: [] }),
      )
      Object.assign(created, { id, files: [file] })
      break
    }
    case "hypothesis": {
      if (!need("--title", title)) return EXIT.USAGE
      const id = nextId(study, "hypothesis")
      const file = `hypotheses/${id}.yaml`
      writeNew(
        study,
        file,
        yaml({
          id,
          schema_version: "1.0",
          drafted_by: by,
          drafted_at: today(),
          title,
          statement: "",
          prediction: "",
          lifecycle: "draft",
          basis: [],
          expects: [],
          changes: [],
        }),
      )
      Object.assign(created, { id, files: [file] })
      break
    }
    case "innovation": {
      if (!need("--title", title)) return EXIT.USAGE
      const hypothesis = options.hypothesis === undefined ? undefined : String(options.hypothesis)
      if (!need("--hypothesis", hypothesis)) return EXIT.USAGE
      if (!study.hypotheses.some((h) => h.id === hypothesis)) return usage(io, `there is no hypothesis '${hypothesis}' in this study`)
      const type = String(options.type ?? "")
      if (!(INNOVATION_TYPES as readonly string[]).includes(type)) return usage(io, `'new innovation' needs --type: ${INNOVATION_TYPES.join(", ")}`)
      const id = nextId(study, "innovation")
      const file = `innovations/${id}.yaml`
      writeNew(study, file, yaml({ id, schema_version: "1.0", drafted_by: by, drafted_at: today(), title, statement: "", hypothesis, type, status: "active", search: [], prior_work: [] }))
      Object.assign(created, { id, files: [file] })
      break
    }
    case "question": {
      if (!need("--title", title)) return EXIT.USAGE
      const hypothesis = options.hypothesis === undefined ? undefined : String(options.hypothesis)
      if (!need("--hypothesis", hypothesis)) return EXIT.USAGE
      if (!study.hypotheses.some((h) => h.id === hypothesis)) return usage(io, `there is no hypothesis '${hypothesis}' in this study`)
      const id = nextId(study, "question")
      const file = `questions/${id}.yaml`
      writeNew(
        study,
        file,
        yaml({
          id,
          schema_version: "1.0",
          drafted_by: by,
          drafted_at: today(),
          title,
          question: options.question === undefined ? title : String(options.question),
          hypothesis,
          approach: options.approach === undefined ? "" : String(options.approach),
          status: "active",
          data_needs: [],
        }),
      )
      Object.assign(created, { id, files: [file] })
      break
    }
    case "dataset": {
      if (!need("--title", title)) return EXIT.USAGE
      const id = nextId(study, "dataset")
      const base = `data/${id}`
      const manifest = `${JSON.stringify({ schema_version: "1.0", files: [], dir_sha256: sha256("") }, null, 2)}\n`
      writeNew(
        study,
        `${base}/dataset.yaml`,
        yaml({
          id,
          schema_version: "1.0",
          title,
          status: "active",
          derived_from: [],
          method: { protocol: "method.md", cites: [] },
          runs: "runs.csv",
          raw: { storage: "git", readonly: true },
          manifest: "manifest.json",
          tables: [],
        }),
      )
      writeNew(study, `${base}/method.md`, `# ${id} Collection protocol\n`)
      writeNew(study, `${base}/runs.csv`, "run_id,started,finished,job_id,code_version,env,status,notes\n")
      writeNew(study, `${base}/manifest.json`, manifest)
      Object.assign(created, { id, files: ["dataset.yaml", "method.md", "runs.csv", "manifest.json"].map((f) => `${base}/${f}`) })
      break
    }
    case "rule": {
      const name = String(options.name ?? "")
      if (!need("--name", name)) return EXIT.USAGE
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) return usage(io, `'${name}' is not a valid rule name; use letters, digits, dashes and underscores`)
      if (study.rules.some((r) => r.id === name) || existsSync(join(study.root, `rules/${name}.yaml`))) return usage(io, `the rule '${name}' already exists`)
      const file = `rules/${name}.yaml`
      writeNew(study, file, yaml({ name, schema_version: "1.0", version: 1, params: {}, definitions: {}, changes: [{ version: 1, date: today(), what: "Created" }] }))
      Object.assign(created, { id: name, files: [file] })
      break
    }
    case "product": {
      const productKind = String(options.kind ?? "table")
      if (!PRODUCT_KINDS.includes(productKind)) return usage(io, `unknown product kind '${productKind}'; use ${PRODUCT_KINDS.join(", ")}`)
      const id = nextId(study, "product")
      const file = "products/products.yaml"
      editYaml(study.root, file, (doc) => addToList(doc, ["products"], { id, kind: productKind, inputs: [], rules: [], answers: [], tests: [] }))
      Object.assign(created, { id, files: [file] })
      break
    }
    case "section": {
      if (!need("--title", title)) return EXIT.USAGE
      const id = nextId(study, "section")
      const file = "presentation/report.yaml"
      editYaml(study.root, file, (doc) => addToList(doc, ["sections"], { id, title, opening: "", answers: [], uses: [], blocks: [] }))
      Object.assign(created, { id, files: [file] })
      break
    }
  }
  if (options.json) json(io, created)
  else io.out(`${created.id}  ${created.files.join(", ")}\n`)
  return EXIT.OK
}

// ------------------------------------------------------------ link/unlink

/** How one kind of reference is stored: the field path in the object that declares it, and its shape. */
interface LinkRule {
  path: Path
  style: "id" | "scalar" | "basis" | "cite" | "rule" | "prior"
}

/** The reference `from` -> `to` is declared in `from` (the first object). Only this one field is edited; the inverse declaration is left alone. */
const LINKS: Record<string, LinkRule> = {
  "hypothesis>source": { path: ["basis"], style: "basis" },
  "hypothesis>question": { path: ["decision_rule", "questions"], style: "id" },
  "hypothesis>product": { path: ["expects"], style: "id" },
  "hypothesis>section": { path: ["report_slot"], style: "scalar" },
  "innovation>hypothesis": { path: ["hypothesis"], style: "scalar" },
  "innovation>source": { path: ["prior_work"], style: "prior" },
  "question>hypothesis": { path: ["hypothesis"], style: "scalar" },
  "question>dataset": { path: ["data_needs"], style: "id" },
  "dataset>dataset": { path: ["derived_from"], style: "id" },
  "dataset>source": { path: ["method", "cites"], style: "cite" },
  "dataset>rule": { path: ["derive", "rules"], style: "rule" },
  "rule>source": { path: ["cites"], style: "cite" },
  "product>hypothesis": { path: ["tests"], style: "id" },
  "product>question": { path: ["answers"], style: "id" },
  "product>dataset": { path: ["inputs"], style: "id" },
  "product>rule": { path: ["rules"], style: "rule" },
  "section>hypothesis": { path: ["answers"], style: "id" },
  "section>product": { path: ["uses"], style: "id" },
}

interface Resolved {
  study: Study
  from: Location
  rule: LinkRule
  /** Path of the field inside the document. */
  path: Path
}

function resolveLink(from: string, to: string, dir: string, io: Io): Resolved | ExitCode {
  const study = openStudy(dir, io)
  if (!study) return EXIT.FAILED
  const objects = registeredObjects(study)
  for (const id of [from, to]) if (!objects.has(id)) return usage(io, `there is no object '${id}' in this study`)
  const reader = readDoc(study)
  const location = locate(study, reader, from)
  if (!location) return usage(io, `${from} cannot be edited (a product that has no entry in products/products.yaml?)`)
  const rule = LINKS[`${objects.get(from)!.kind}>${objects.get(to)!.kind}`]
  if (!rule) {
    const allowed = Object.keys(LINKS)
      .filter((k) => k.startsWith(`${objects.get(from)!.kind}>`))
      .map((k) => k.split(">")[1])
    return usage(
      io,
      `a ${objects.get(from)!.kind} cannot refer to a ${objects.get(to)!.kind}${allowed.length > 0 ? `; it can refer to: ${allowed.join(", ")}` : ""}. Name the object that declares the reference first`,
    )
  }
  return { study, from: location, rule, path: [...location.base, ...rule.path] }
}

const isExit = (x: Resolved | ExitCode): x is ExitCode => typeof x === "number"

function ruleEntry(study: Study, name: string): string {
  return `${name}@${study.rules.find((r) => r.id === name)?.data.version ?? 1}`
}

const ruleName = (entry: unknown) => String(entry).split("@")[0]

export function linkCommand(from: string, to: string, dir: string, options: EditOptions, io: Io): ExitCode {
  const resolved = resolveLink(from, to, dir, io)
  if (isExit(resolved)) return resolved
  const { study, rule, path } = resolved
  const role = options.role === undefined ? undefined : String(options.role)
  if (rule.style === "basis" && (role === undefined || !(BASIS_ROLES as readonly string[]).includes(role))) return usage(io, `a basis needs --role: ${BASIS_ROLES.join(", ")}`)

  // The list of questions lives inside the decision rule, which has required fields of its own: it is written first, by hand.
  if (path.includes("decision_rule") && !isMap(parseDocument(readFileSync(join(study.root, resolved.from.file), "utf8")).get("decision_rule", true)))
    return usage(io, `${from} has no decision_rule yet; write the decision rule first (see the draft-hypothesis Skill), then link its questions`)

  const outcome = editYaml(study.root, resolved.from.file, (doc): "added" | "updated" | false => {
    const entries = listAt(doc, path)
    switch (rule.style) {
      case "id":
        if (entries.includes(to)) return false
        addToList(doc, path, to)
        return "added"
      case "scalar":
        if (doc.getIn(path) === to) return false
        doc.setIn(path, to)
        return "added"
      case "basis": {
        if ((entries as { source?: string; role?: string }[]).some((e) => e.source === to && e.role === role)) return false
        const extra = Object.fromEntries(["locator", "claim", "quote"].filter((k) => options[k] !== undefined).map((k) => [k, String(options[k])]))
        addToList(doc, path, { source: to, role, ...extra })
        return "added"
      }
      case "cite": {
        if ((entries as { source?: string; role?: string }[]).some((e) => e.source === to && (role === undefined || e.role === role))) return false
        addToList(doc, path, { source: to, ...(role ? { role } : {}), ...(options.locator ? { locator: String(options.locator) } : {}) })
        return "added"
      }
      case "prior": {
        if ((entries as { source?: string }[]).some((e) => e.source === to)) return false
        addToList(doc, path, { source: to, done: String(options.done ?? ""), difference: String(options.difference ?? "") })
        return "added"
      }
      case "rule": {
        const entry = ruleEntry(study, to)
        if (entries.includes(entry)) return false
        const stale = entries.findIndex((e) => ruleName(e) === to)
        if (stale >= 0) {
          doc.setIn([...path, stale], entry)
          return "updated"
        }
        addToList(doc, path, entry)
        return "added"
      }
    }
  })

  if (options.json) json(io, { from, to, status: outcome === false ? "unchanged" : outcome })
  else io.out(outcome === false ? `${from} already refers to ${to}\n` : `${outcome === "updated" ? "updated" : "linked"} ${from} -> ${to}\n`)
  // The envelope of a product is written by its producer, so a change to the declared lineage makes a built product stale until it is rebuilt. A product that has no envelope yet needs no note.
  const built = study.products.find((p) => p.id === from)?.envelope !== undefined
  if (outcome !== false && resolved.from.kind === "product" && built && !options.json) io.out(`note: ${from} must be rebuilt; until then validate reports it as stale\n`)
  return EXIT.OK
}

export function unlinkCommand(from: string, to: string, dir: string, options: EditOptions, io: Io): ExitCode {
  const resolved = resolveLink(from, to, dir, io)
  if (isExit(resolved)) return resolved
  const { study, rule, path } = resolved
  const role = options.role === undefined ? undefined : String(options.role)

  const removed = editYaml(study.root, resolved.from.file, (doc) => {
    if (rule.style === "scalar") {
      if (doc.getIn(path) !== to) return false
      doc.deleteIn(path)
      return 1
    }
    const count = removeFromList(doc, path, (entry) => {
      const e = entry as { source?: string; role?: string }
      switch (rule.style) {
        case "id":
          return entry === to
        case "rule":
          return ruleName(entry) === to
        default:
          return e.source === to && (role === undefined || e.role === role)
      }
    })
    return count > 0 ? count : false
  })
  if (removed === false) return usage(io, `${from} does not refer to ${to}${role ? ` with role ${role}` : ""}`)
  if (options.json) json(io, { from, to, removed })
  else io.out(`unlinked ${from} -> ${to}${removed > 1 ? ` (${removed} entries)` : ""}\n`)
  return EXIT.OK
}

// ---------------------------------------------------------------- retire

/** Marks an object retired, in the field the metamodel names for its kind. The ID stays in the study and is never reused. */
export function retireCommand(id: string, dir: string, options: EditOptions, io: Io): ExitCode {
  const study = openStudy(dir, io)
  if (!study) return EXIT.FAILED
  const objects = registeredObjects(study)
  const target = objects.get(id)
  if (!target) return usage(io, `there is no object '${id}' in this study`)
  const successor = options.supersededBy === undefined ? undefined : String(options.supersededBy)
  if (successor !== undefined) {
    const other = objects.get(successor)
    if (!other) return usage(io, `there is no object '${successor}' to supersede ${id}`)
    if (other.kind !== target.kind) return usage(io, `${id} is a ${target.kind} but ${successor} is a ${other.kind}`)
  }
  const location = locate(study, readDoc(study), id)
  if (!location) return usage(io, `${id} cannot be edited (a product that has no entry in products/products.yaml?)`)

  const field = retiredField(location.kind)
  const changed = editYaml(study.root, location.file, (doc) => {
    const at = (key: string): Path => [...location.base, key]
    let touched = false
    if (doc.getIn(at(field)) !== "retired") {
      doc.setIn(at(field), "retired")
      touched = true
    }
    if (successor !== undefined && doc.getIn(at("superseded_by")) !== successor) {
      doc.setIn(at("superseded_by"), successor)
      touched = true
    }
    return touched ? true : false
  })

  // Objects that still refer to the retired one are listed so the owner can decide what to do with them.
  const after = validateStudy(study.root)
  const stillUsedBy = [...new Set(after.edges.filter((e) => e.to === id).map((e) => e.from))].sort()
  // A verdict that cites a retired product no longer stands (E-EVIDENCE-RETIRED): its hypothesis must be judged again.
  const judgeAgain = [
    ...new Set(after.issues.filter((i) => i.code === "E-EVIDENCE-RETIRED" && after.edges.some((e) => e.rel === "evidence" && e.from === i.id && e.to === id)).map((i) => i.id)),
  ].sort()
  if (options.json) json(io, { id, retired: true, changed: changed !== false, superseded_by: successor ?? null, stillUsedBy, judgeAgain })
  else {
    io.out(changed === false ? `${id} is already retired\n` : `retired ${id}${successor ? ` (superseded by ${successor})` : ""}\n`)
    if (stillUsedBy.length > 0) io.out(`still used by: ${stillUsedBy.join(", ")}\n`)
    if (judgeAgain.length > 0) io.out(`judge again: ${judgeAgain.join(", ")} (their verdicts cite ${id})\n`)
  }
  return EXIT.OK
}
