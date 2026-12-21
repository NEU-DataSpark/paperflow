import { existsSync, readFileSync } from "node:fs"
import { extname, join, posix } from "node:path"

import { buildModel, type Model } from "./model.ts"
import { productTable, readCell } from "./query.ts"
import type { Product } from "./schema.ts"
import type { SectionObject, Study } from "./study.ts"
import { renderSvg, VERDICT_COLORS } from "./svg.ts"
import { textBlocks } from "./text.ts"
import type { Validation } from "./validate.ts"

// The presentation page: one self-contained HTML file written from the records of a study.
// It only arranges what the records already say (the overview diagram, the recorded verdicts, the report text with its numbers read from the
// products, the sources, the products with their limits and the issues `validate` found). It computes nothing and judges nothing.
// The same study always gives the same bytes: everything is sorted or in file order, and there is no timestamp.

/** What the pieces of the page share. */
interface Ctx {
  study: Study
  model: Model
  /** The numbers met while the report was written, by reference. */
  figures: Map<string, Figure>
  /** Stale products and why. */
  stale: Map<string, string>
}

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const list = (items: readonly string[]) => (items.length === 0 ? "-" : items.join(", "))

// --- Markdown -------------------------------------------------------------------------------------------------------------------------------

/** A number of the report: where it comes from, the value recorded in the product and how it is shown. */
interface Figure {
  ref: string
  recorded: string
  shown: string
}

/** Rounds in decimal, half away from zero, so that 31.45 shows as 31.5 although its binary value is a little below. */
function roundHalfAwayFromZero(value: number, decimals: number): string {
  const rounded = Math.round(Number(`${Math.abs(value)}e${decimals}`))
  return `${value < 0 && rounded !== 0 ? "-" : ""}${Number(`${rounded}e-${decimals}`).toFixed(decimals)}`
}

/**
 * Shows a recorded value the way its column declares: `format` is `0`, `0.00` or `#,##0.0` (fixed decimals, optional thousands separator),
 * with a trailing `%` for a percentage; `unit` follows the value unless the format already shows it. Anything else, and any value that
 * is not a plain number, is shown as recorded. This is display only: the recorded value is kept beside it in the table of figures.
 */
export function formatValue(value: string, column?: { unit?: string; format?: string }): string {
  const format = /^(#,##)?0(?:\.(0+))?(%)?$/.exec(column?.format ?? "")
  const number = Number(value)
  if (!format || value.trim() === "" || !Number.isFinite(number)) return column?.unit && !column.format?.includes("%") ? `${value} ${column.unit}` : value
  const decimals = format[2]?.length ?? 0
  const scaled = format[3] ? Number((number * 100).toPrecision(12)) : number
  const [whole = "", fraction] = roundHalfAwayFromZero(scaled, decimals).split(".")
  const text = `${format[1] ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") : whole}${fraction !== undefined ? `.${fraction}` : ""}`
  return format[3] ? `${text}%` : column?.unit ? `${text} ${column.unit}` : text
}

const TOKEN = /\{\{cite:([^}\s]+)\}\}|\{\{cell:([^#}\s]+)#([^@}]*)@([^}]+)\}\}|\{\{literal:\s*([^}]*)\}\}|`([^`\n]+)`/g

function emphasis(escaped: string): string {
  return escaped
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener">$1</a>')
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<![*\w])\*([^*\n]+)\*(?![*\w])/g, "<em>$1</em>")
}

/** Inline Markdown plus the report references: `{{cell:...}}` becomes the value read from the product, `{{cite:...}}` a link to the source. */
function inline(study: Study, figures: Map<string, Figure>, text: string): string {
  let out = ""
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    out += emphasis(esc(text.slice(last, m.index)))
    last = m.index + m[0].length
    const [, cite, product, key, column, literal, code] = m
    if (cite !== undefined) out += `<a class="cite" href="#${esc(cite)}">[${esc(cite)}]</a>`
    else if (product !== undefined) {
      const ref = `${product}#${key}@${column}`
      const recorded = readCell(study, product, key ?? "", column ?? "").value ?? ""
      const shown = formatValue(
        recorded,
        study.products.find((p) => p.id === product)?.envelope?.data.columns?.find((c) => c.name === column),
      )
      figures.set(ref, { ref, recorded, shown })
      out += `<span class="cell" title="${esc(ref)}">${esc(shown)}</span>`
    } else if (literal !== undefined) out += esc(literal.trim())
    else out += `<code>${esc(code ?? "")}</code>`
  }
  return out + emphasis(esc(text.slice(last)))
}

/** The small subset of Markdown the report text uses: headings, paragraphs, lists, fenced code and inline emphasis. */
export function renderMarkdown(study: Study, markdown: string, figures: Map<string, Figure> = new Map()): string {
  const html: string[] = []
  const lines = markdown.split(/\r?\n/)
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    if (line.trim() === "") {
      i++
      continue
    }
    const fence = /^(```|~~~)/.exec(line)
    if (fence) {
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i]!.startsWith(fence[1]!)) code.push(lines[i++]!)
      i++
      html.push(`<pre><code>${esc(code.join("\n"))}</code></pre>`)
      continue
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (heading) {
      const level = Math.min(6, heading[1]!.length + 3)
      html.push(`<h${level}>${inline(study, figures, heading[2]!)}</h${level}>`)
      i++
      continue
    }
    const item = /^\s*([-*]|\d+\.)\s+/
    if (item.test(line)) {
      const ordered = /^\s*\d+\./.test(line)
      const items: string[] = []
      while (i < lines.length && item.test(lines[i]!)) items.push(`<li>${inline(study, figures, lines[i++]!.replace(item, ""))}</li>`)
      html.push(`<${ordered ? "ol" : "ul"}>${items.join("")}</${ordered ? "ol" : "ul"}>`)
      continue
    }
    const paragraph: string[] = []
    while (i < lines.length && lines[i]!.trim() !== "" && !/^(```|~~~|#{1,6}\s)/.test(lines[i]!) && !item.test(lines[i]!)) paragraph.push(lines[i++]!.trim())
    html.push(`<p>${inline(study, figures, paragraph.join(" "))}</p>`)
  }
  return html.join("\n")
}

// --- Pieces ---------------------------------------------------------------------------------------------------------------------------------

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif" }

function table(headers: readonly string[], rows: readonly (readonly string[])[], className = ""): string {
  if (rows.length === 0) return `<p class="none">None.</p>`
  const head = `<tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>`
  const body = rows.map((cells) => `<tr>${cells.join("")}</tr>`).join("\n")
  return `<div class="scroll"><table${className ? ` class="${className}"` : ""}><thead>${head}</thead>\n<tbody>\n${body}\n</tbody></table></div>`
}

const td = (text: string) => `<td>${esc(text)}</td>`

function badge(status: string): string {
  const colors = VERDICT_COLORS[status]
  const style = colors ? ` style="background:${colors.fill};border-color:${colors.stroke}"` : ""
  return `<span class="badge"${style}>${esc(status)}</span>`
}

/** An image output of a product as markup: an SVG inline, a raster image as a data URI. The study overview is drawn from the records, so it is never out of date. */
function productImage(study: Study, model: Model, id: string, role: string): string {
  const product = study.products.find((p) => p.id === id)
  const envelope = product?.envelope
  if (!envelope) return `<p class="none">${esc(id)} has not been built.</p>`
  // The overview is drawn once, in the Overview section at the top of the page (a second copy would repeat the element IDs of the SVG).
  if (envelope.data.kind === "study-overview") return `<p class="meta">The study overview (${esc(envelope.data.title)}) is the <a href="#overview">diagram at the top of this page</a>.</p>`
  const output = envelope.data.outputs.find((o) => o.role === role) ?? envelope.data.outputs.find((o) => o.role === "image" || o.role === "chart")
  const path = output ? join(study.root, posix.join(envelope.dir, output.path)) : undefined
  if (!output || path === undefined || !existsSync(path)) return `<p class="none">The image of ${esc(id)} was not found.</p>`
  const extension = extname(output.path).toLowerCase()
  const caption = `<figcaption>${esc(envelope.data.title)}</figcaption>`
  if (extension === ".svg") return `<figure>${readFileSync(path, "utf8").replace(/^\s*<\?xml[^>]*\?>\s*/, "")}${caption}</figure>`
  const mime = MIME[extension]
  if (!mime) return `<p class="none">The image of ${esc(id)} has a format that cannot be shown here (${esc(extension || "no extension")}).</p>`
  return `<figure><img alt="${esc(envelope.data.title)}" src="data:${mime};base64,${readFileSync(path).toString("base64")}">${caption}</figure>`
}

function limitsList(product: Product): string {
  if (product.limits.length === 0) return ""
  return `<ul class="limits">${product.limits.map((l) => `<li class="${l.severity}"><strong>${l.severity === "warn" ? "Warning" : "Limit"}:</strong> ${esc(l.text)}</li>`).join("")}</ul>`
}

/** What a shown product carries with it: a flag when it is stale or not `ok`, and its limits. Nothing is hidden. */
function productNotes(ctx: Ctx, id: string): string {
  const envelope = ctx.study.products.find((p) => p.id === id)?.envelope?.data
  if (!envelope) return ""
  const flags = [envelope.status !== "ok" ? `status ${envelope.status}${envelope.status_note ? `: ${envelope.status_note}` : ""}` : "", ctx.stale.has(id) ? `stale: ${ctx.stale.get(id)}` : ""].filter(
    (f) => f !== "",
  )
  return `${flags.length === 0 ? "" : `<p class="flag"><strong>${esc(id)} is not fully reliable:</strong> ${flags.map(esc).join("; ")}.</p>`}${limitsList(envelope)}`
}

function productTableBlock(ctx: Ctx, id: string): string {
  const envelope = ctx.study.products.find((p) => p.id === id)?.envelope
  const data = productTable(ctx.study, id)
  if (!envelope || !data) return `<p class="none">${esc(id)} has no data table.</p>`
  const key = new Set(envelope.data.key ?? [])
  const rows = data.rows.map((row) => data.header.map((name) => `<td${key.has(name) ? ' class="key"' : ""}>${esc(row[name] ?? "")}</td>`))
  return `<figure>${table(data.header, rows, "data")}<figcaption>${esc(id)}: ${esc(envelope.data.title)} (status: ${esc(envelope.data.status)})</figcaption></figure>${productNotes(ctx, id)}`
}

/** The recorded verdict of each hypothesis a section answers, with its actor, so the report is never read without them. */
function answersHtml(ctx: Ctx, ids: readonly string[]): string {
  if (ids.length === 0) return ""
  const items = ids.map((id) => {
    const h = ctx.study.hypotheses.find((x) => x.id === id)
    const verdict = h?.data.verdict
    return `<li><a href="#${esc(id)}">${esc(id)}</a> ${esc(h?.data.title ?? "")}: ${badge(verdict?.status ?? "none")}${verdict?.judged_by ? ` judged by ${esc(verdict.judged_by)}` : ""}</li>`
  })
  return `<div class="answers"><p class="meta">Hypotheses answered here, with their recorded verdicts:</p><ul>${items.join("")}</ul></div>`
}

function sectionHtml(ctx: Ctx, entry: SectionObject): string {
  const { study, model } = ctx
  const { section } = entry
  const texts = textBlocks(study, entry)
  let textIndex = 0
  const blocks = section.blocks.map((block) => {
    let html: string
    if (block.text !== undefined) html = renderMarkdown(study, texts[textIndex++]?.body ?? "", ctx.figures)
    else if (block.product !== undefined)
      html = block.as === "image" || block.as === "chart" ? productImage(study, model, block.product, block.as) + productNotes(ctx, block.product) : productTableBlock(ctx, block.product)
    else html = ""
    return block.collapsed ? `<details><summary>${esc(block.product ?? "Text")}</summary>${html}</details>` : html
  })
  const answers = model.sections.find((s) => s.id === entry.id)?.answers ?? section.answers
  return [
    `<section class="report-section" id="${esc(entry.id)}">`,
    `<h3>${esc(section.title)} <span class="id">${esc(entry.id)}</span></h3>`,
    section.opening ? `<p class="opening">${inline(study, ctx.figures, section.opening)}</p>` : "",
    ...blocks,
    answersHtml(ctx, answers),
    "</section>",
  ]
    .filter((s) => s !== "")
    .join("\n")
}

/** Every number of the report with its reference, the value recorded in the product and the command that traces it. */
function figuresHtml(figures: Map<string, Figure>): string {
  const rows = [...figures.values()]
    .sort((a, b) => (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0))
    .map((f) => [td(f.ref), td(f.shown), td(f.recorded), `<td><code>${esc(`paperflow trace '${f.ref}'`)}</code></td>`])
  return table(["Cell", "Shown as", "Recorded value", "Trace it"], rows)
}

const CSS = `
:root { color-scheme: light; --line: #cfd8dc; --muted: #546e7a; --ink: #1b2a33; --bg: #ffffff; --soft: #f5f7f8; }
* { box-sizing: border-box; }
body { margin: 0; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", "Noto Sans", "Noto Sans CJK SC", sans-serif; color: var(--ink); background: var(--bg); }
header, main, footer { max-width: 1100px; margin: 0 auto; padding: 0 20px; }
header { padding-top: 32px; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
h1 { margin: 0 0 4px; font-size: 1.8rem; line-height: 1.25; }
h2 { margin: 40px 0 12px; font-size: 1.3rem; padding-top: 12px; border-top: 1px solid var(--line); }
h3 { margin: 28px 0 8px; font-size: 1.1rem; }
.id, .meta { color: var(--muted); font-size: .85rem; font-weight: 400; }
.purpose { margin: 4px 0 8px; color: var(--muted); }
nav { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 12px 0 0; font-size: .9rem; }
a { color: #0b57a4; }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: .9rem; }
th, td { border: 1px solid var(--line); padding: 6px 8px; text-align: left; vertical-align: top; }
th { background: var(--soft); }
td.key { font-weight: 600; }
.badge { display: inline-block; padding: 0 8px; border: 1px solid #90a4ae; border-radius: 10px; background: #fff; font-size: .85rem; white-space: nowrap; }
figure { margin: 12px 0; }
figure > svg, figure > img { max-width: 100%; height: auto; }
figure > svg { width: 100%; }
figcaption { color: var(--muted); font-size: .85rem; }
.cell { padding: 0 3px; border-bottom: 1px dotted var(--muted); background: var(--soft); font-variant-numeric: tabular-nums; }
.cite { text-decoration: none; font-size: .85em; }
.opening { font-weight: 600; }
.limits { margin: 4px 0 12px; padding-left: 20px; font-size: .9rem; color: var(--muted); }
.flag { margin: 4px 0; padding: 6px 10px; border-left: 4px solid #ef6c00; background: #fff8e1; font-size: .9rem; }
.answers ul { margin: 2px 0 8px; padding-left: 20px; font-size: .9rem; }
.limits .warn { color: #8a4b00; }
.none { color: var(--muted); font-style: italic; }
.notice { padding: 10px 14px; border: 1px solid var(--line); border-left: 4px solid #90a4ae; background: var(--soft); font-size: .9rem; }
.notice p { margin: 4px 0; }
pre { overflow-x: auto; padding: 10px; background: var(--soft); }
code { font-family: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace; font-size: .9em; }
footer { padding-top: 24px; padding-bottom: 40px; color: var(--muted); font-size: .85rem; }
@media print { nav { display: none; } h2 { break-after: avoid; } figure, tr { break-inside: avoid; } }
`

/** What a reader must not read into this page. Fixed text: it does not depend on the study. */
const NOT_CHECKED = [
  "A page without errors says that the structure, the references and the recorded hashes hold. It says nothing about whether a conclusion is right.",
  "Paperflow did not rebuild any product. A product's numbers are what its producer recorded; the limits listed with each product say what they do and do not cover.",
  "A verdict is a record written by the actor named beside it. Paperflow does not compute or judge verdicts.",
  "The warnings above are part of the result. Each one is either fixed or accepted and stated by the people who own the study.",
]

/**
 * The presentation page of a study. The study must have passed `validate` without errors; the command checks that before calling this.
 * `validation.issues` therefore holds warnings only, and they are shown in full.
 */
export function renderHtml(validation: Validation): string {
  const { study } = validation
  const model = buildModel(study)
  const sections = study.sections.filter((s) => s.section.status !== "retired")
  const hypotheses = study.hypotheses.filter((h) => h.data.lifecycle !== "retired")
  const stale = new Map(validation.stale.map((s) => [s.id, s.reason]))
  // The report is written first: it collects the numbers that the table of figures lists.
  const ctx: Ctx = { study, model, figures: new Map(), stale }
  const reportHtml = sections.length === 0 ? `<p class="none">The report has no sections yet.</p>` : sections.map((s) => sectionHtml(ctx, s)).join("\n")
  const warnings = validation.issues

  const verdictRows = hypotheses.map((h) => {
    const verdict = h.data.verdict
    const rule = h.data.decision_rule
    const frozen = rule ? `v${rule.version}, frozen ${rule.frozen_at}${rule.frozen_by ? ` by ${rule.frozen_by}` : ""}` : "no decision rule"
    return [
      `<td><a href="#${esc(h.id)}">${esc(h.id)}</a></td>`,
      td(h.data.title),
      `<td>${verdict ? badge(verdict.status) : badge("none")}</td>`,
      td(verdict?.judged_by ? `${verdict.judged_by}${verdict.judged_at ? `, ${verdict.judged_at}` : ""}` : "-"),
      td(frozen),
      td(verdict ? list(verdict.evidence) : "-"),
      td(verdict?.reasons ?? ""),
    ]
  })

  const hypothesisDetails = hypotheses.map((h) => {
    const rows = [h.data.statement ? `<p>${esc(h.data.statement)}</p>` : "", h.data.prediction ? `<p><strong>Prediction:</strong> ${esc(h.data.prediction)}</p>` : ""].filter((s) => s !== "")
    return `<div class="hypothesis" id="${esc(h.id)}"><h3>${esc(h.id)} ${esc(h.data.title)}</h3>${rows.join("")}</div>`
  })

  const cited = (id: string) => model.hypotheses.filter((h) => h.basis.some((b) => b.source === id)).map((h) => h.id)
  const sourceRows = study.sources.map((s) => {
    const node = model.sources.find((x) => x.id === s.id)
    const verified = s.data.verified
    return [
      `<td id="${esc(s.id)}">${esc(s.id)}</td>`,
      td(node?.title ?? s.id),
      td(s.data.type),
      td(verified ? `${verified.status}${verified.by ? ` (${verified.by})` : ""}` : "unverified"),
      td(s.data.copy ? "stored" : "link only"),
      td(list(cited(s.id))),
    ]
  })

  const productRows = study.products.map((p) => {
    const envelope = p.envelope?.data
    return [
      `<td id="${esc(p.id)}">${esc(p.id)}</td>`,
      td(envelope?.title ?? p.id),
      td(envelope?.kind ?? p.declared?.kind ?? ""),
      td(envelope?.status ?? "not built"),
      td(stale.get(p.id) ?? "no"),
      `<td>${envelope ? (envelope.limits.length === 0 ? "-" : `<ul class="limits">${envelope.limits.map((l) => `<li class="${l.severity}">${esc(l.text)}</li>`).join("")}</ul>`) : "-"}</td>`,
    ]
  })

  const warningRows = warnings.map((i) => [td(i.code), td(i.id || "-"), td(i.file), td(i.message)])
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

  return `<!doctype html>
<html lang="${esc(model.language ?? "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(model.title)}</title>
<style>${CSS}</style>
</head>
<body>
<header>
<h1>${esc(model.title)}</h1>
${model.purpose ? `<p class="purpose">${esc(model.purpose)}</p>` : ""}
<p class="meta">Study <code>${esc(model.name)}</code> · ${count(model.sources.length, "source")}, ${count(model.hypotheses.length, "hypothesis", "hypotheses")}, ${count(model.datasets.length, "dataset")}, ${count(model.products.length, "product")}, ${count(sections.length, "report section")} · ${warnings.length === 0 ? "0 errors, no warnings" : `0 errors, ${count(warnings.length, "warning")}`}</p>
<nav><a href="#overview">Overview</a><a href="#verdicts">Verdicts</a><a href="#report">Report</a><a href="#figures">Numbers</a><a href="#sources">Sources</a><a href="#products">Products</a><a href="#warnings">Warnings</a><a href="#limits">What this page does not say</a></nav>
</header>
<main>
<section id="overview">
<h2>Overview</h2>
<p>The main lineage, read from left to right: sources, hypotheses coloured by their recorded verdict, data, products and the report.</p>
<figure>${renderSvg(model)}</figure>
</section>

<section id="verdicts">
<h2>Recorded verdicts</h2>
<p>Each verdict is shown with who judged it and the decision rule it was judged against.</p>
${table(["ID", "Hypothesis", "Verdict", "Judged by", "Decision rule", "Evidence", "Reasons"], verdictRows)}
${hypothesisDetails.join("\n")}
</section>

<section id="report">
<h2>${esc(study.report?.data.title ?? model.title)}</h2>
<p class="meta">Every number below is read from the cell of a product (hover to see which); every citation links to a source.</p>
${reportHtml}
</section>

<section id="figures">
<h2>Numbers in the report</h2>
<p>Each number is read from the cell of a product and shown as its column declares. Run the command beside it to see the chain behind it: product, data, rule, hypothesis and source.</p>
${figuresHtml(ctx.figures)}
</section>

<section id="sources">
<h2>Sources</h2>
${table(["ID", "Title", "Type", "Verified", "Copy", "Basis of"], sourceRows)}
</section>

<section id="products">
<h2>Products and their limits</h2>
${table(["ID", "Title", "Kind", "Status", "Stale", "Limits"], productRows)}
</section>

<section id="warnings">
<h2>Warnings</h2>
${warnings.length === 0 ? `<p class="none">No warnings.</p>` : table(["Code", "Object", "File", "Message"], warningRows)}
</section>

<section id="limits">
<h2>What this page does not say</h2>
<div class="notice">
${NOT_CHECKED.map((line) => `<p>${esc(line)}</p>`).join("\n")}
</div>
</section>
</main>
<footer>
<p>Generated by <code>paperflow render</code> from the records of this study. Do not edit by hand; run the command again.</p>
</footer>
</body>
</html>
`
}
