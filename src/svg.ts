import type { Model } from "./model.ts"

// The study overview diagram, an opt-in output of `paperflow graph`. The Paperflow Viewer draws its own, so a study does not need to keep this image. Six columns from left to right:
// sources, hypotheses, questions, datasets, products that test a hypothesis, and the report. The same study always gives the same bytes.

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// Layout, in pixels.
const MARGIN = 28
const GAP = 56
const NODE_H = 72
const ROW = 86 // node height plus the gap between two rows
const TOP = 96 // y of the first row
const PAD = 10 // padding inside a node
const CARD_PAD = 14 // padding inside the report card

const COLUMNS = {
  sources: { x: MARGIN, w: 176 },
  hypotheses: { x: MARGIN + 176 + GAP, w: 232 },
  questions: { x: MARGIN + 176 + GAP + 232 + GAP, w: 224 },
  datasets: { x: MARGIN + 176 + GAP + 232 + GAP + 224 + GAP, w: 196 },
  products: { x: MARGIN + 176 + GAP + 232 + GAP + 224 + GAP + 196 + GAP, w: 176 },
  report: { x: MARGIN + 176 + GAP + 232 + GAP + 224 + GAP + 196 + GAP + 176 + GAP, w: 244 },
} as const
const WIDTH = COLUMNS.report.x + COLUMNS.report.w + MARGIN

export const VERDICT_COLORS: Record<string, { fill: string; stroke: string }> = {
  supported: { fill: "#e8f5e9", stroke: "#2e7d32" },
  refuted: { fill: "#ffebee", stroke: "#c62828" },
  mixed: { fill: "#f3e5f5", stroke: "#6a1b9a" },
  not_supported: { fill: "#fff3e0", stroke: "#ef6c00" },
  inconclusive: { fill: "#fffde7", stroke: "#f9a825" },
  untested: { fill: "#f5f5f5", stroke: "#757575" },
}
const LEGEND_ORDER = ["supported", "refuted", "mixed", "not_supported", "inconclusive", "untested"]
const PLAIN = { fill: "#ffffff", stroke: "#90a4ae" }

// Text width is estimated, not measured: a Latin character is 6.6 px and a CJK character is 12 px. Kept in tenths of a pixel so sums are exact.
const LATIN = 66
const WIDE = 120

function isWide(char: string): boolean {
  const c = char.codePointAt(0) ?? 0
  return (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || c >= 0x20000
}

/** Estimated width of a text in tenths of a pixel. */
export function textWidth(text: string): number {
  let total = 0
  for (const char of text) total += isWide(char) ? WIDE : LATIN
  return total
}

/**
 * Wraps a text at word boundaries into lines no wider than `width` pixels. A word wider than a line is broken between characters.
 * When the text needs more than `maxLines` lines, the last line ends with an ellipsis (shortened until it fits).
 */
export function wrapText(text: string, width: number, maxLines = Infinity): string[] {
  const limit = width * 10
  const lines: string[] = []
  let current = ""
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const candidate = current === "" ? word : `${current} ${word}`
    if (textWidth(candidate) <= limit) {
      current = candidate
      continue
    }
    if (current !== "") lines.push(current)
    let rest = Array.from(word)
    while (textWidth(rest.join("")) > limit && rest.length > 1) {
      let take = 1
      while (take < rest.length - 1 && textWidth(rest.slice(0, take + 1).join("")) <= limit) take++
      lines.push(rest.slice(0, take).join(""))
      rest = rest.slice(take)
    }
    current = rest.join("")
  }
  if (current !== "") lines.push(current)
  if (lines.length <= maxLines) return lines

  const kept = lines.slice(0, maxLines)
  let last = Array.from(kept[maxLines - 1] ?? "")
  while (last.length > 0 && textWidth(`${last.join("")}…`) > limit) last = last.slice(0, -1)
  kept[maxLines - 1] = `${last.join("").trimEnd()}…`
  return kept
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
/** Numbers are written with at most two decimals and no trailing zeros. */
const num = (n: number) => String(Math.round(n * 100) / 100)

interface Box {
  id: string
  x: number
  y: number
  w: number
  h: number
}

const midY = (b: Box) => b.y + b.h / 2

/** Rows a column needs, and the y of its first row when it is centred in the grid. */
const startY = (columnRows: number, gridRows: number) => TOP + ((gridRows - columnRows) * ROW) / 2
const rowsHeight = (rows: number) => rows * ROW - (ROW - NODE_H)

function verdictOf(model: Model, id: string): string {
  return model.hypotheses.find((h) => h.id === id)?.verdict ?? "untested"
}

export function renderSvg(model: Model): string {
  const sources = model.sources
  const hypotheses = model.hypotheses
  const questions = model.questions
  const datasets = model.datasets
  // Only products that test a hypothesis are drawn; a context product is not.
  const products = model.products.filter((p) => p.tests.length > 0)

  // The report column: one card per section, each as tall as a whole number of rows.
  const cards = model.sections.map((section) => {
    const title = wrapText(section.title, COLUMNS.report.w - 2 * CARD_PAD, Infinity)
    const opening = wrapText(section.opening, COLUMNS.report.w - 2 * CARD_PAD, Infinity)
    const hasAnswers = section.answers.length > 0
    const titleBase = 24
    const openingBase = titleBase + (title.length - 1) * 16 + 20
    const answersBase = openingBase + (opening.length === 0 ? 0 : (opening.length - 1) * 16 + 26)
    const countsBase = answersBase + 18
    const lastBase = hasAnswers ? countsBase : opening.length === 0 ? titleBase + (title.length - 1) * 16 : openingBase + (opening.length - 1) * 16
    const rows = Math.max(1, Math.ceil((lastBase + 2 * CARD_PAD) / ROW))
    return { section, title, opening, hasAnswers, titleBase, openingBase, answersBase, countsBase, rows }
  })
  const cardRows = cards.reduce((sum, c) => sum + c.rows, 0)

  const gridRows = Math.max(1, sources.length, hypotheses.length, questions.length, datasets.length, products.length, cardRows)
  const bottom = TOP + rowsHeight(gridRows)
  const height = bottom + 78

  const place = (items: { id: string }[], column: { x: number; w: number }): Box[] => {
    const y0 = startY(items.length, gridRows)
    return items.map((item, i) => ({ id: item.id, x: column.x, y: y0 + i * ROW, w: column.w, h: NODE_H }))
  }
  const sourceBoxes = place(sources, COLUMNS.sources)
  const hypothesisBoxes = place(hypotheses, COLUMNS.hypotheses)
  const questionBoxes = place(questions, COLUMNS.questions)
  const datasetBoxes = place(datasets, COLUMNS.datasets)
  const productBoxes = place(products, COLUMNS.products)
  let cardY = startY(cardRows, gridRows)
  const cardBoxes: Box[] = cards.map((c) => {
    const box = { id: c.section.id, x: COLUMNS.report.x, y: cardY, w: COLUMNS.report.w, h: rowsHeight(c.rows) }
    cardY += c.rows * ROW
    return box
  })

  // Lineage edges, drawn from the left node to the right node and sorted by the ID of the left node, then of the right node.
  const edges = new Map<string, { from: Box; to: Box }>()
  const link = (from: Box | undefined, to: Box | undefined) => {
    if (from && to) edges.set(`${from.id}\0${to.id}`, { from, to })
  }
  const byId = (boxes: Box[]) => new Map(boxes.map((b) => [b.id, b]))
  const sourceById = byId(sourceBoxes)
  const hypothesisById = byId(hypothesisBoxes)
  const questionById = byId(questionBoxes)
  const datasetById = byId(datasetBoxes)
  const productById = byId(productBoxes)
  const cardById = byId(cardBoxes)
  for (const h of hypotheses) {
    for (const b of h.basis) link(sourceById.get(b.source), hypothesisById.get(h.id))
    for (const q of h.questions) link(hypothesisById.get(h.id), questionById.get(q))
  }
  for (const q of questions) for (const d of q.data) link(questionById.get(q.id), datasetById.get(d))
  for (const p of products) for (const d of p.inputs) link(datasetById.get(d), productById.get(p.id))
  for (const s of model.sections) for (const p of s.uses) link(productById.get(p), cardById.get(s.id))

  const out: string[] = []
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="t d" font-family="'Noto Sans CJK SC','PingFang SC','Microsoft YaHei','Segoe UI',Helvetica,Arial,sans-serif">`,
    `<title id="t">${escape(model.title)}</title>`,
    `<desc id="d">Lineage of the study: sources, hypotheses with their recorded verdicts, the questions they are split into, datasets, products and the report result.</desc>`,
    `<rect width="${WIDTH}" height="${height}" fill="#fafafa"/>`,
    `<text x="${MARGIN}" y="40" font-size="22" font-weight="700" fill="#1a1a1a">${escape(model.title)}</text>`,
    `<text x="${MARGIN}" y="62" font-size="12" fill="#555">Study ${escape(model.name)} · from the sources at the start to the recorded result at the end</text>`,
  )
  const headers: [string, number][] = [
    ["START: SOURCES", COLUMNS.sources.x],
    ["HYPOTHESES", COLUMNS.hypotheses.x],
    ["QUESTIONS", COLUMNS.questions.x],
    ["DATA", COLUMNS.datasets.x],
    ["PRODUCTS", COLUMNS.products.x],
    ["RESULT: REPORT", COLUMNS.report.x],
  ]
  for (const [text, x] of headers) out.push(`<text x="${x}" y="82" font-size="11" font-weight="700" fill="#555" letter-spacing="0.5">${text}</text>`)

  for (const { from, to } of [...edges.values()].sort((a, b) => cmp(a.from.id, b.from.id) || cmp(a.to.id, b.to.id))) {
    const x1 = from.x + from.w
    const x2 = to.x
    const xm = x1 + (x2 - x1) / 2
    out.push(`<path d="M${num(x1)} ${num(midY(from))} C${num(xm)} ${num(midY(from))} ${num(xm)} ${num(midY(to))} ${num(x2)} ${num(midY(to))}" fill="none" stroke="#9aa5b1" stroke-width="1.4"/>`)
  }

  /** One node: a box with the ID, the wrapped title and an optional line of facts at the bottom. */
  const node = (box: Box, title: string, maxLines: number, info: string | undefined, verdict?: string) => {
    const colors = verdict === undefined ? PLAIN : (VERDICT_COLORS[verdict] ?? VERDICT_COLORS.untested!)
    const textWidthPx = box.w - 2 * PAD
    out.push(`<rect x="${num(box.x)}" y="${num(box.y)}" width="${box.w}" height="${box.h}" rx="6" fill="${colors.fill}" stroke="${colors.stroke}" stroke-width="1.4"/>`)
    out.push(`<text x="${num(box.x + PAD)}" y="${num(box.y + 17)}" font-size="11" font-weight="700" fill="#1a1a1a">${escape(box.id)}</text>`)
    if (verdict !== undefined)
      out.push(`<text x="${num(box.x + box.w - PAD)}" y="${num(box.y + 17)}" font-size="11" font-weight="700" fill="${colors.stroke}" text-anchor="end">${escape(verdict)}</text>`)
    wrapText(title, textWidthPx, maxLines).forEach((line, i) => out.push(`<text x="${num(box.x + PAD)}" y="${num(box.y + 33 + 14 * i)}" font-size="12" fill="#1a1a1a">${escape(line)}</text>`))
    if (info !== undefined) out.push(`<text x="${num(box.x + PAD)}" y="${num(box.y + 63)}" font-size="10" fill="#666">${escape(wrapText(info, textWidthPx, 1)[0] ?? "")}</text>`)
  }

  sources.forEach((s, i) => node(sourceBoxes[i]!, s.title, 2, `${s.type} · ${s.verified}`))
  hypotheses.forEach((h, i) => node(hypothesisBoxes[i]!, h.title, 3, undefined, h.verdict ?? "untested"))
  questions.forEach((q, i) => node(questionBoxes[i]!, q.title, 2, q.products.length === 0 ? "no product yet" : `answered by ${q.products.join(", ")}`))
  datasets.forEach((d, i) => {
    const facts = [...(d.derivedFrom.length === 0 ? [] : [`from ${d.derivedFrom.join(", ")}`]), ...(d.rules.length === 0 ? [] : [`${d.rules.length === 1 ? "rule" : "rules"} ${d.rules.join(", ")}`])]
    node(datasetBoxes[i]!, d.title, 2, facts.length === 0 ? undefined : facts.join(" · "))
  })
  products.forEach((p, i) => node(productBoxes[i]!, p.title, 2, `${p.kind} · ${p.status}`))

  cards.forEach((c, i) => {
    const box = cardBoxes[i]!
    const x = box.x + CARD_PAD
    out.push(`<rect x="${num(box.x)}" y="${num(box.y)}" width="${box.w}" height="${num(box.h)}" rx="8" fill="#ffffff" stroke="#37474f" stroke-width="1.6"/>`)
    c.title.forEach((line, n) => out.push(`<text x="${num(x)}" y="${num(box.y + c.titleBase + 16 * n)}" font-size="13" font-weight="700" fill="#1a1a1a">${escape(line)}</text>`))
    c.opening.forEach((line, n) => out.push(`<text x="${num(x)}" y="${num(box.y + c.openingBase + 16 * n)}" font-size="12" fill="#333">${escape(line)}</text>`))
    if (c.hasAnswers) {
      out.push(`<text x="${num(x)}" y="${num(box.y + c.answersBase)}" font-size="11" fill="#555">Answers ${escape(c.section.answers.join(", "))}</text>`)
      const counts = new Map<string, number>()
      for (const id of c.section.answers) counts.set(verdictOf(model, id), (counts.get(verdictOf(model, id)) ?? 0) + 1)
      const text = [...counts.entries()]
        .sort(([a], [b]) => cmp(a, b))
        .map(([status, n]) => `${n} ${status}`)
        .join(" · ")
      out.push(`<text x="${num(x)}" y="${num(box.y + c.countsBase)}" font-size="12" font-weight="700" fill="#1a1a1a">${escape(text)}</text>`)
    }
  })

  out.push(`<text x="${MARGIN}" y="${num(bottom + 32)}" font-size="11" font-weight="700" fill="#555">RECORDED VERDICT</text>`)
  let x10 = MARGIN * 10
  for (const status of LEGEND_ORDER) {
    const colors = VERDICT_COLORS[status]!
    out.push(`<rect x="${num(x10 / 10)}" y="${num(bottom + 44)}" width="14" height="14" rx="3" fill="${colors.fill}" stroke="${colors.stroke}" stroke-width="1.4"/>`)
    out.push(`<text x="${num(x10 / 10 + 20)}" y="${num(bottom + 55)}" font-size="11" fill="#333">${status}</text>`)
    x10 += 200 + Array.from(status).length * LATIN + 260
  }
  out.push("</svg>")
  return `${out.join("\n")}\n`
}
