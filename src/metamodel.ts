import { KINDS, METAMODEL, type Collection, type Kind, type LinkSpec, type ObjectOf } from "./generated/metamodel.ts"
import type { Study } from "./study.ts"

// Works on any kind through the table generated from metamodel/study.pfm, so adding a reference or a kind is a change to the metamodel, not to this file.

export { KINDS, METAMODEL, PREFIX, type Kind } from "./generated/metamodel.ts"

/** The object type of a kind: `ObjectFor<"product">` is a `ProductObject`. */
export type ObjectFor<K extends Kind> = ObjectOf<(typeof METAMODEL)[K]["collection"]>

/** `name@3` gives `{name, version}`; a plain name gives no version. */
export function splitRuleRef(ref: string): { name: string; version?: number } {
  const at = ref.lastIndexOf("@")
  if (at < 0) return { name: ref }
  return { name: ref.slice(0, at), version: Number(ref.slice(at + 1)) }
}

/** A reference as an object declares it. `to` is an ID, or a rule name for references to rules. */
export interface Reference {
  from: string
  to: string
  rel: string
  /** The kind the target must have. */
  expects: Kind
  /** File that declares the reference, relative to the study root. */
  file: string
}

interface ErasedSpec {
  collection: Collection
  file: (object: unknown) => string
  retired: (object: unknown) => boolean
  retiredField: string
  links: readonly LinkSpec<unknown>[]
}

/** The specs of every kind with the object type erased, so one loop can walk all of them. */
const SPECS = KINDS.map((kind) => ({ kind, spec: METAMODEL[kind] as unknown as ErasedSpec }))

const objectsOf = (study: Study, spec: ErasedSpec) => study[spec.collection] as readonly { id: string }[]

/** Calls `visit` for every object of the study, kind by kind in metamodel order, with the file that declares its references. */
export function forEachObject(study: Study, visit: (kind: Kind, object: { id: string }, file: string) => void): void {
  for (const { kind, spec } of SPECS) for (const object of objectsOf(study, spec)) visit(kind, object, spec.file(object))
}

/** Whether an object of the given kind is marked retired. */
export function isRetired<K extends Kind>(kind: K, object: ObjectFor<K>): boolean {
  return (METAMODEL[kind] as unknown as ErasedSpec).retired(object)
}

/** The field that marks an object of the kind retired (`lifecycle` for hypotheses, `status` for the others). */
export const retiredField = (kind: Kind): string => METAMODEL[kind].retiredField

/** The distinct values of one reference of an object, read from every path the metamodel gives for it. Throws for a relation the kind does not declare. */
export function linkTargets<K extends Kind>(kind: K, rel: string, object: ObjectFor<K>): string[] {
  const link = (METAMODEL[kind] as unknown as ErasedSpec).links.find((l) => l.rel === rel)
  if (!link) throw new Error(`the metamodel declares no '${rel}' reference for ${kind}`)
  return [...new Set(link.read(object).flatMap((value) => (value === undefined ? [] : [targetOf(link, value)])))]
}

/** The name a reference value points to: the value itself, or the part before `@` for versioned references. */
const targetOf = (link: LinkSpec<unknown>, value: string) => (link.versioned ? splitRuleRef(value).name : value)

/** Every reference the metamodel declares, in study order, duplicates included. */
export function declaredReferences(study: Study): Reference[] {
  const refs: Reference[] = []
  for (const { spec } of SPECS) {
    for (const object of objectsOf(study, spec)) {
      const file = spec.file(object)
      for (const link of spec.links) {
        for (const value of link.read(object)) if (value !== undefined) refs.push({ from: object.id, to: targetOf(link, value), rel: link.rel, expects: link.target, file })
      }
    }
  }
  return refs
}

/** The IDs (rule names for rules) of the retired objects of each kind. */
export function retiredIds(study: Study): Record<Kind, Set<string>> {
  const gone = Object.fromEntries(KINDS.map((kind) => [kind, new Set<string>()])) as Record<Kind, Set<string>>
  for (const { kind, spec } of SPECS) for (const object of objectsOf(study, spec)) if (spec.retired(object)) gone[kind].add(object.id)
  return gone
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** The value at a path without list steps. */
function valueAt(value: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((current, field) => (isRecord(current) ? current[field] : undefined), value)
}

/**
 * A copy of `value` without the list elements whose reference is dropped. The last list step of the path is the list that loses elements:
 * for `data.basis[].source` a basis entry goes, for `data.expects[]` the ID itself goes. A path without a list step drops nothing.
 */
function prune(value: unknown, path: readonly string[], drop: (target: string) => boolean): unknown {
  const [head, ...rest] = path
  if (head === undefined || !isRecord(value)) return value
  const many = head.endsWith("[]")
  const field = many ? head.slice(0, -2) : head
  const child = value[field]
  if (child === undefined) return value
  if (!many) return { ...value, [field]: prune(child, rest, drop) }
  if (!Array.isArray(child)) return value
  if (rest.some((s) => s.endsWith("[]"))) return { ...value, [field]: child.map((item) => prune(item, rest, drop)) }
  return {
    ...value,
    [field]: child.filter((item) => {
      const target = rest.length === 0 ? item : valueAt(item, rest)
      return typeof target !== "string" || !drop(target)
    }),
  }
}

/** The study without its retired objects and without every reference to one, so a retired object appears nowhere in the overview and the graphs. */
export function withoutRetired(full: Study): Study {
  const gone = retiredIds(full)
  if (KINDS.every((kind) => gone[kind].size === 0)) return full
  const study: Study = { ...full }
  for (const { kind, spec } of SPECS) {
    const kept = objectsOf(full, spec)
      .filter((object) => !gone[kind].has(object.id))
      .map((object) =>
        spec.links.reduce<unknown>((current, link) => {
          const drop = (value: string) => gone[link.target].has(targetOf(link, value))
          return link.paths.reduce((acc, path) => (path.some((s) => s.endsWith("[]")) ? prune(acc, path, drop) : acc), current)
        }, object),
      )
    ;(study as unknown as Record<Collection, unknown[]>)[spec.collection] = kept
  }
  return study
}
