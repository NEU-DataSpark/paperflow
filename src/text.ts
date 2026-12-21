import { existsSync, readFileSync } from "node:fs"
import { join, posix } from "node:path"

import type { SectionObject, Study } from "./study.ts"

/** `{{cite:S-001}}` and `{{cell:P-003#key@column}}` references in report text (decision D11). */
export const CITE_RE = /\{\{cite:([^}\s]+)\}\}/g
export const CELL_RE = /\{\{cell:([^#}\s]+)#([^@}]*)@([^}]+)\}\}/g

/** A piece of report text a section points to with `{text: "file.md#anchor"}`. */
export interface TextBlock {
  /** Section the block belongs to. */
  section: string
  /** Path of the Markdown file relative to the study root. */
  file: string
  anchor: string
  /** The text under the heading, or undefined when the file or the heading is missing. */
  body?: string
}

/** Reads the text under the heading whose slug equals `anchor` (compared in lower case), up to the next heading of the same or a higher level. */
export function extractAnchor(markdown: string, anchor: string): string | undefined {
  const lines = markdown.split(/\r?\n/)
  const wanted = anchor.toLowerCase()
  let level = 0
  const out: string[] = []
  for (const line of lines) {
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (level === 0) {
      if (heading && heading[2]!.toLowerCase().replace(/\s+/g, "-") === wanted) level = heading[1]!.length
      continue
    }
    if (heading && heading[1]!.length <= level) break
    out.push(line)
  }
  return level === 0 ? undefined : out.join("\n").trim()
}

export function textBlocks(study: Study, section: SectionObject): TextBlock[] {
  const blocks: TextBlock[] = []
  for (const block of section.section.blocks) {
    if (block.text === undefined) continue
    const [fileName = "", anchor = ""] = block.text.split("#")
    const file = posix.join("presentation", fileName)
    const path = join(study.root, file)
    blocks.push({ section: section.id, file, anchor, body: existsSync(path) ? extractAnchor(readFileSync(path, "utf8"), anchor) : undefined })
  }
  return blocks
}

/** Sources cited with `{{cite:...}}` in a text. */
export function citedIds(text: string): string[] {
  return [...text.matchAll(CITE_RE)].map((m) => m[1]!)
}

/**
 * Finds the first bare number in prose (decision G9): Arabic digits outside headings, fenced code, code spans, `{{...}}` references and IDs.
 * Returns the offending fragment, or undefined when the text has none.
 */
export function findBareNumber(text: string): string | undefined {
  const prose = text
    .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, " ")
    .replace(/^#{1,6}\s.*$/gm, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\b[A-Z]-\d+(\.\d+)*\b/g, " ")
  const match = /\S*\d+\S*/.exec(prose)
  return match?.[0]
}
