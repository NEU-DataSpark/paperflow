// What the Git history of a study says about its frozen decision rules. The hypothesis file alone cannot show that the freeze fields
// were deleted and the rule frozen again with other criteria; the committed versions of the file can.
// Only the criteria and the freeze date are compared, so that a migration of the other fields of a rule is not taken for a rewrite.
import { parse } from "yaml"

import { head, repoOf, revisions, showFile } from "./git.ts"
import { canonicalJson, frozenRuleHash, sha256 } from "./hash.ts"

export interface FrozenState {
  version: number
  criteria: string
  commit: string
}

/** What decides the verdict and when it was settled: the tests (but not which question each is filed under), `support_if`, `refute_if` and `frozen_at`. */
function criteriaHash(rule: Record<string, unknown>): string {
  const tests = ((rule.tests ?? []) as Record<string, unknown>[]).map(({ question: _question, ...test }) => test)
  return sha256(canonicalJson({ tests, support_if: rule.support_if ?? null, refute_if: rule.refute_if ?? null, frozen_at: rule.frozen_at ?? null }))
}

/**
 * The frozen states committed for each hypothesis file (path from the study root), newest first. A committed version counts only when its
 * recorded hash fits its content. Empty when the study is in no Git repository.
 */
export function frozenHistory(root: string): Map<string, FrozenState[]> {
  const found = new Map<string, FrozenState[]>()
  const repo = repoOf(root)
  if (!repo || head(repo) === undefined) return found
  for (const { commit, path } of revisions(repo, `${repo.prefix}hypotheses`)) {
    const rule = committedRule(showFile(repo, commit, path)?.toString("utf8"))
    if (typeof rule?.frozen_version !== "number" || frozenRuleHash(rule) !== rule.frozen_sha256) continue
    const file = path.slice(repo.prefix.length)
    found.set(file, [...(found.get(file) ?? []), { version: rule.version as number, criteria: criteriaHash(rule), commit }])
  }
  return found
}

function committedRule(text: string | undefined): Record<string, unknown> | undefined {
  try {
    return (parse(text ?? "") as { decision_rule?: Record<string, unknown> } | null)?.decision_rule
  } catch {
    return undefined
  }
}

/** The committed state with the highest version, the newest of them when there are several. */
const highest = (states: readonly FrozenState[]): FrozenState | undefined => [...states].sort((a, b) => b.version - a.version)[0]

const frozenIn = (state: FrozenState) => `version ${state.version} in commit ${state.commit.slice(0, 8)}`

/** Why the history forbids this rule to be frozen as it is, or undefined: other criteria need a higher version and a `changes` entry for it. */
export function rewritten(states: readonly FrozenState[], rule: Record<string, unknown>, changes: readonly { version?: unknown }[]): string | undefined {
  const criteria = criteriaHash(rule)
  const other = highest(states.filter((s) => s.criteria !== criteria))
  if (!other) return undefined
  const version = rule.version as number
  if (version <= other.version)
    return `the decision rule was frozen with other tests, conditions or \`frozen_at\` as ${frozenIn(other)}: a changed rule needs a \`version\` higher than ${other.version}, a \`changes\` entry for it and a new freeze`
  if (!changes.some((c) => c.version === version))
    return `the tests, conditions or \`frozen_at\` of the decision rule differ from ${frozenIn(other)}, and \`changes\` has no entry with \`version: ${version}\``
  return undefined
}

/** For a rule that is not frozen now, or is gone: that the history holds a freeze of it, or undefined. */
export function unfrozen(states: readonly FrozenState[]): string | undefined {
  const last = highest(states)
  return last && `the decision rule was frozen as ${frozenIn(last)} and is not frozen now: restore it, or bump \`version\`, add a \`changes\` entry and freeze it again`
}
