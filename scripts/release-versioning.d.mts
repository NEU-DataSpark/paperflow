// Types for release-versioning.mjs, which runs in the publish workflow with plain Node and no build step.

export interface ReleaseSummary {
  tag_name?: unknown
  draft?: unknown
  prerelease?: unknown
}

export type FetchLike = (input: string, init?: { headers?: Record<string, string> }) => Promise<Response>

export function parseStableVersion(value: unknown, label?: string): string
export function extractStableVersionFromTag(tagName: unknown): string
export function compareStableVersions(left: string, right: string): number
export function buildDevVersion(baseVersion: string, env?: Record<string, string | undefined>): string
export function selectNextUnreleasedReleaseVersion(releases: readonly unknown[]): string | undefined
export function selectLatestPublishedReleaseVersion(releases: readonly unknown[]): string | undefined
export function incrementPatchVersion(version: string): string
export function fetchRepositoryReleases(options: { repository?: string; githubToken?: string; fetchImpl?: FetchLike }): Promise<ReleaseSummary[]>
export function resolveDevelopmentBaseVersion(options: {
  packageVersion: string
  explicitTagName?: string
  repository?: string
  githubToken?: string
  requireUnreleasedTag?: boolean
  fetchImpl?: FetchLike
}): Promise<string>
