/** Parses RFC 4180 CSV into rows of strings. Handles quoted fields, doubled quotes, CRLF and a missing final newline. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ""
  let quoted = false
  let touched = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"') {
      quoted = true
      touched = true
    } else if (ch === ",") {
      row.push(field)
      field = ""
      touched = true
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++
      if (touched || field !== "") {
        row.push(field)
        rows.push(row)
      }
      row = []
      field = ""
      touched = false
    } else {
      field += ch
      touched = true
    }
  }
  if (touched || field !== "") {
    row.push(field)
    rows.push(row)
  }
  return rows
}

/** A table read from CSV: the header and the rows as objects keyed by column name. */
export interface CsvTable {
  header: string[]
  rows: Record<string, string>[]
}

export function readTable(text: string): CsvTable {
  const [header = [], ...rest] = parseCsv(text)
  const rows = rest.map((cells) => Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ""])))
  return { header, rows }
}
