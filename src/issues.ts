/** One finding of `paperflow validate` (docs/decisions.md, section 3.1). */
export interface Issue {
  /** Stable code such as `E-REF`. Codes starting with `E-` are errors and codes starting with `W-` are warnings. */
  code: string
  severity: "error" | "warning"
  /** ID of the object the issue is about, or an empty string when it is about the study as a whole. */
  id: string
  /** Path of the file, relative to the study root. */
  file: string
  message: string
}

/** Collects issues while a study is loaded and checked. */
export class IssueLog {
  readonly items: Issue[] = []

  add(code: string, id: string, file: string, message: string): void {
    const severity = code.startsWith("W-") ? "warning" : "error"
    this.items.push({ code, severity, id, file, message })
  }

  /** Issues sorted by code, then ID, then file and message, so the output is the same on every run. */
  sorted(): Issue[] {
    const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
    return [...this.items].sort((a, b) => cmp(a.code, b.code) || cmp(a.id, b.id) || cmp(a.file, b.file) || cmp(a.message, b.message))
  }
}
