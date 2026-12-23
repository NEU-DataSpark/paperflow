# Design: posters

**Status:** Implemented: the `paperflow poster` commands, the issue codes, the `write-poster` Skill and `tests/poster.test.ts` in `paperflow`, the sheet in `paperflow-viewer`, the guide in `paperflow.docs` and an example in `paperflow-demo`. The use case is still to be written. It adds a second kind of output next to the paper of [UC-3 Author a paper](../use-cases/uc-3-author.md). When it is implemented, the parts that hold move into a use case and this file is removed.

## The problem

A study also has to be presented: a poster at a conference poster session, a roadshow, a booth. A poster is not a short paper. It shows a chosen part of the work on one large page, it is often made while the work is still running, and one study usually has several posters for different events. Paperflow has no record for it, so a poster is drawn by hand and its numbers, charts and verdicts lose their link to the study.

## Decisions

1. **A poster is its own root (`POSTER.yaml`)**, not a kind of paper and not derived from one. It reads one or more studies and never writes to them. It can be made before any paper exists.
2. **Posters are independent of each other.** Each has its own folder, for example `posters/<name>/`. Any number can draw on the same study.
3. **A poster picks what it shows.** There is no `scope.yaml`, no `materials.yaml` and no list of excluded hypotheses.
4. **What it does show stays tied to the records.** Numbers are cell references, sources are citations, charts and tables are products, and a verdict badge is generated from the hypothesis record. The poster cannot type a verdict.
5. **Work in progress can be shown, if the poster says so.** A `partial` product is allowed when the poster carries a preliminary note. Stale, failed and unbuilt products are not.
6. **Paperflow records and checks; it does not typeset.** Paperflow Viewer draws the poster, as it does for papers with its typesetter.
7. **No review or revision records in the first version.** Snapshots are enough to say which version was printed.

## Layout of a poster root

```
POSTER.yaml        name, title, subtitle, language, event (free text), authors, credits, footer,
                   format, preliminary, studies: {alias: relative path}
panels.yaml        the columns of the poster, in order, each with its blocks
text.md            the poster's own prose, one `## <anchor>` heading per text block
assets/            diagrams, logos and QR codes: images that are not study products
snapshots/v1.yaml  hashes of the study objects, texts and assets at a version, and each study's commit
```

```yaml
schema_version: "1.0"
name: roadshow
title: "When does addition stop being associative?"
subtitle: "Four number systems and one floating-point control"
authors: ["Ada Lovelace", "Alan Turing"]
credits: "Advisor: Grace Hopper"
footer: "Computing: a laptop. Data: simulated."
format: {width: 36, height: 24, unit: in}
theme: {primary: "#1d3557", logo: assets/logo.png}
preliminary: "Results as of the date of the snapshot; the control runs are not finished."
studies: {assoc: ../..}
```

`authors` and `credits` are text for the header, not actors: they are not checked against the team. `format` records the printed size. Paperflow checks its shape only.

## Panels and blocks

The reference layout is a landscape research poster: a header band (title, subtitle, authors), four equal numbered columns, and a footer band. `paperflow poster init` writes four panels: Motivation and Pipeline, Method and Definitions, Results and Analysis, Use Case and Conclusions. The number and titles of the panels are the author's to change.

```yaml
schema_version: "1.0"
panels:
  - title: "Results and Analysis"
    blocks:
      - {heading: "The control differs", text: text.md#control, style: callout}
      - stats:
          - {value: "{{cell:assoc:P-001#float64@violations}}", label: "violations"}
      - {product: assoc:P-001, as: chart, chart: violation-rate-by-domain}
      - hypotheses:
          - {ref: assoc:H-001, label: "Exact systems are associative"}
      - {asset: assets/pipeline.svg, alt: "From triples to the two addition orders"}
```

Each block has exactly one of these, and may add a `heading`:

| Block | Shows | Used for |
| --- | --- | --- |
| `text` | A section of `text.md`; `style` is `plain` (default), `callout`, `banner` or `note` | Prose, numbered steps, definitions, the closing message |
| `stats` | Large numbers with a label each; a value is a cell or `{{literal: n}}` | The size of the experiment, the headline result |
| `product` | A product as `chart`, `table` or `image`, with the same fields as a paper block | Figures and tables |
| `hypotheses` | A card per hypothesis: its `H-n` number, the poster's `label`, and the recorded verdict | The questions, and the conclusions |
| `asset` | An image file of the poster | Method diagrams, logos, QR codes |
| `row` | Two or three of the blocks above side by side | Paired definitions |

The number rule of papers holds for all of the poster's own words: `text.md`, the title and subtitle, the labels and the preliminary note (`E-NUMBER`). An `asset` is for drawings that carry no result. The CLI cannot see inside an image, so this is a rule of the Skill.

## CLI

| Command | Does |
| --- | --- |
| `paperflow poster init <dir> --name <n> --title <t> --study alias=path` | Creates the root with the four panels |
| `paperflow poster validate [dir]` | Checks shape, references, numbers, charts and assets |
| `paperflow poster status [dir]` | What the poster shows, what is not `ok`, and what changed since the snapshot |
| `paperflow poster snapshot [dir]` | As `paper snapshot`: writes `snapshots/vN.yaml`, commits it and tags `poster/<name>/vN` |
| `paperflow poster export [dir] --out <file>` | The index a typesetting tool reads: panels, blocks, files and hashes |

`panels.yaml` is edited by hand, as the blocks of a paper are. `poster status --json` also carries the whole layout, so the viewer can draw a poster before its first snapshot. An uncommitted change in another paper or poster of the same repository does not hold a snapshot back. All commands take `--json`, and output is deterministic. The loading of studies, the references, the number markers and the snapshot code are shared with papers.

Issue codes: `E-SCHEMA`, `E-STUDY`, `E-REF`, `E-KEY`, `E-NUMBER`, `E-CHART` and `W-UNVERIFIED` keep their meanings. New ones:

| Code | Severity | When |
| --- | --- | --- |
| `E-ASSET` | error | An asset is missing or lies outside the poster root |
| `W-POSTER-STALE` | warning | Something the poster shows changed since the latest snapshot. Blocks the export |

`W-PRODUCT-NOT-OK` applies to every product a block shows or takes a number from, and blocks the export. The one exception is a `partial` product in a poster that has a `preliminary` note, which the typesetting tool must print.

The export also refuses while there are errors, when there is no snapshot, and when the poster changed since the latest one.

## Drawing it (Paperflow Viewer)

The viewer finds `posters/` as it finds `papers/`, and shows each poster as one page of the recorded size, scaled to the window.

- The page is HTML and CSS with `@page` set to the poster's size, so **Print, then Save as PDF**, gives the file for the print shop. The preview and the print are the same layout.
- A poster is read to understand the work, so the sheet is used in full. A chart takes the height its panel has left, and the type of the whole sheet is enlarged until the fullest panel is full. It is never made smaller than the sheet's base size.
- `as: chart` is drawn in the page from the product's declaration, so its labels are sized for a poster. `as: image` shows the drawn output, which was made for a page of a paper.
- A panel whose content does not fit is marked with the amount of overflow, on screen and in print; room that is still empty is pointed out on screen only. Nothing is cut or shrunk silently.
- Colours and the logo are settings of the poster; the viewer ships neutral default colours and no fonts (it asks for Lato and falls back to a system sans-serif).

Alternative considered: set the poster with Typst, like a paper. It is already in the viewer image and gives a PDF from the command line, but the layout would be written twice (Typst for the print, HTML for the preview). A command-line PDF with a headless browser can be added later if printing by hand is not enough; it would add a browser to the image.

## The Skill

`write-poster`, next to `write-paper`:

1. Ask for the event, the audience, the size and the one message a passer-by should take away.
2. Ask which hypotheses and results to show.
3. Fill the four panels: few words, figures first. The text rules of `write-section` hold.
4. `poster validate`, then look at the page in the viewer and remove content until no panel overflows.
5. Commit, `poster snapshot`, print.

The vendored `venue-templates` poster guidelines give sizes and reading distances.

## Plan

1. **paperflow** (done, except the use case): move the parts shared with papers out of `paper.ts`; schema, `poster` commands, issue codes, the Skill, fixtures and tests; update the use cases and `references/issues.md`.
2. **paperflow-viewer:** discover posters, the poster page, the print style and the overflow mark.
3. **paperflow.docs and paperflow-demo:** a guide page, the CLI and issue code references, and one example poster for the demo study.

## Not in the first version

- Review comments, AI reviewers and revisions for posters.
- A talk script or timed pitch for the presenter.
- Taking text from a paper's sections.
- A visual editor for panels.
- Generating QR codes; they are added as assets.

## Settled questions

- **Verdict wording.** A poster shows the recorded verdict only. A poster that needs another conclusion records it in the study first.
- **Command-line PDF.** Printing from the browser is enough for the first version.
