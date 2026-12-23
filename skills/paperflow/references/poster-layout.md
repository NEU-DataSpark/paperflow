# Poster layout and object fields

A poster root holds `POSTER.yaml`. It reads studies and never writes to them. `paperflow poster init` creates the skeleton; the rest is edited by hand. Use [write-poster](../write-poster/SKILL.md).

```
POSTER.yaml        the header, the printed size and the studies
panels.yaml        the columns of the poster in order, each with its blocks
text.md            the poster's own prose, one `## <anchor>` heading per text block
assets/            diagrams, logos and QR codes: images that are not study products
snapshots/v1.yaml  hashes of the study objects and the poster's files at a version, and each study's commit
```

## POSTER.yaml

```yaml
name: roadshow
title: "When does addition stop being associative?"
subtitle: "Exact number systems and a floating-point control"
schema_version: "1.0"
language: en
event: "Department poster session"
authors: ["Ada Lovelace", "Alan Turing"]
credits: "Advisor: Grace Hopper"
footer: "Data: simulated."
format: {width: 36, height: 24, unit: in}       # unit: in | mm | cm
theme: {primary: "#1d3557", accent: "#c1121f", logo: assets/logo.png}
preliminary: "The control runs are not finished." # only while something is
studies: {assoc: ../..}
```

`name`, `title`, `schema_version` and `studies` are required. `authors` and `credits` are text for the header; they are not checked against a team.

## panels.yaml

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
      - row:
          - {asset: assets/pipeline.svg, alt: "From triples to the two addition orders"}
          - {text: text.md#definition}
```

A block has exactly one of these, and may add a `heading`:

| Block | Fields | Shows |
| --- | --- | --- |
| `text` | `file.md#anchor`; `style`: `plain` (default), `callout`, `banner` or `note` | Prose of the poster |
| `stats` | a list of `{value, label}` | Large numbers; a value is a cell or `{{literal: n}}` |
| `product` | `as`: `chart`, `table` or `image`; `chart` names one the product declares | A figure or table of a study |
| `hypotheses` | a list of `{ref, label}` | A card per hypothesis with its recorded verdict (`untested` without one). A `verdict` or `status` field here is `E-SCHEMA` |
| `asset` | a path inside the poster root, and `alt` | A diagram, logo or QR code |
| `row` | two or three of the blocks above | Blocks side by side; a row cannot hold a row |

The number rule covers the title, subtitle, preliminary note, panel titles, headings, stat values and labels, hypothesis labels and text blocks. Authors, credits, footer, event and `alt` are not checked.

## Snapshot and export

`snapshots/vN.yaml` lists `objects` (each study object the poster shows, with the SHA-256 of its record) and `files` (`POSTER.yaml`, `panels.yaml` and every text file and image they name). A difference in either is `W-POSTER-STALE`. `paperflow poster export` writes JSON with `snapshot`, `poster` (the header), `panels` (each block with a `type`, and the verdict of each hypothesis), `products` (record and output files with hashes), `sources` and `files`. Paths are relative to the poster root. Markers in text are left as written: the typesetting tool resolves them.
