import { createHash } from "node:crypto"

/** SHA-256 of a string (UTF-8) or of bytes, as lowercase hex. */
export function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex")
}

/**
 * Canonical JSON as in RFC 8785 (JCS): object keys sorted by UTF-16 code units, no whitespace.
 * String and number serialisation of `JSON.stringify` already matches the RFC for the values YAML and JSON produce.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`
}

/** Directory hash of the spec: files sorted by path, each as `path\0file-sha256\n`, then the SHA-256 of the whole string. */
export function dirSha256(files: readonly { path: string; sha256: string }[]): string {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return sha256(sorted.map((f) => `${f.path}\0${f.sha256}\n`).join(""))
}

/** The content a frozen decision rule is hashed over: the rule without `frozen_sha256`, `frozen_by` and `frozen_version` (decisions D13 and D29). */
export function frozenRuleHash(rule: Record<string, unknown>): string {
  const { frozen_sha256: _hash, frozen_by: _by, frozen_version: _version, ...rest } = rule
  return sha256(canonicalJson(rest))
}

/**
 * The hash of a rule file that products record and staleness compares (decision D30): only `version`, `params` and `definitions`,
 * canonicalised like D13. A missing `params` or `definitions` counts as empty. `cites`, `changes` and everything else are left out,
 * so adding a citation or a note does not make products stale.
 */
export function ruleContentHash(rule: { version: unknown; params?: unknown; definitions?: unknown; [field: string]: unknown }): string {
  return sha256(canonicalJson({ version: rule.version, params: rule.params ?? {}, definitions: rule.definitions ?? {} }))
}
