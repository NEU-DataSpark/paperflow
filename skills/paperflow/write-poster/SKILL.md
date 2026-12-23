---
name: write-poster
description: Make a research poster from one or more paperflow studies, for a conference poster session, a roadshow or a booth, so that every number, chart and verdict on it leads back to the study - create the poster root, choose what it shows, fill the panels, check, take a snapshot and export the index. Use when the user wants a poster or a poster presentation of a study, another version of a poster for another event, or when `paperflow poster validate` reports E-ASSET, W-POSTER-STALE or a problem in panels.yaml.
---

# Make a poster

A poster is its own root (`POSTER.yaml`), one folder per poster, usually `posters/<name>/`. It reads studies and **never changes them**. It shows a chosen part of the work: there is no scope to account for, and a second poster for another event is simply another folder. It does not need a paper.

Paperflow records and checks. **It does not draw the poster**: a typesetting tool reads the export index. References into a study are `alias:ID`, as in a paper: `assoc:H-001`, `assoc:P-001`, a cell as `assoc:P-001#key@column`. The fields are in [references/poster-layout.md](../references/poster-layout.md). The person owns the message, the choice of results and the wording; you do the legwork and stop to ask at those points.

## Steps

1. **Ask first.** The event and who walks past, the printed size, and the one message a passer-by should take away.
2. **Create the poster.** `paperflow poster init posters/<name> --title "<title>" --study assoc=../.. --author "<name>"` (repeat `--study` and `--author`). It starts with four columns (motivation and pipeline, method and definitions, results and analysis, use case and conclusions) and a 36 by 24 inch landscape format; change both in `panels.yaml` and `POSTER.yaml` as the event requires.
3. **Choose what to show.** Run `paperflow status` in the study and ask the person which hypotheses and results go on the poster. Leaving a result out is allowed. Do not word what stays as if the rest did not exist, and never present a refuted or inconclusive result as a success.
4. **Fill the panels** in `panels.yaml`, and the prose in `text.md` under one `## <anchor>` heading per text block. Few words and large figures first: a passer-by reads for seconds. The rules of [write-section](../write-section/SKILL.md) hold for every word of the poster, headings and labels included: a number is `{{cell:assoc:P-001#key@column}}` or `{{literal: 2}}`, a source is `{{cite:assoc:S-001}}`.
   - A **verdict** is shown with a `hypotheses` block; the badge comes from the record. If the poster needs a conclusion the study does not record, record it in the study first ([judge-hypothesis](../judge-hypothesis/SKILL.md)).
   - A **figure with data** is a `product` block, so build it as a product ([analyze-data](../analyze-data/SKILL.md), `design-product`). An `asset` block is for method diagrams, logos and QR codes under `assets/`. Never put a result into an asset: the tool cannot see inside an image.
5. **Work in progress.** A `partial` product may be shown only when `preliminary:` in `POSTER.yaml` says what is preliminary. A stale, failed or unbuilt product may not: rebuild it in the study.
6. **Check.** `paperflow poster validate posters/<name> --json`, fix every error and settle every warning ([references/issues.md](../references/issues.md)). `paperflow poster status` lists what the poster shows.
7. **Look at it and use the whole sheet.** Draw it with the typesetting tool. A passer-by should understand the work from the sheet alone: what was asked, how it was tested, what came out, what it does not show, and where to find the study. Where room is left, add a figure or an explanation from the study; where a panel does not fit, cut. Do not shrink text to make room. Paperflow Viewer enlarges type and charts to fill the panels, marks on screen how much room is left, draws `as: chart` from the product's declaration and shows the drawn file for `as: image` (keep `image` for a chart with point labels or an inset). The poster guidelines of [venue-templates](../../third-party/venue-templates/SKILL.md) give sizes and reading distances.
8. **Snapshot.** Commit the poster and its studies, then `paperflow poster snapshot posters/<name>` writes `snapshots/vN.yaml`, commits that one file and tags it `poster/<name>/vN`. It refuses over errors and over uncommitted changes (`--force` overrides only the latter); `--push` and `--trailer 'Key: value'` work as for a paper. Take it for the version that is printed.
9. **Export index.** `paperflow poster export posters/<name> --out index.json` writes the header, the panels and the locations and hashes of everything they show. It refuses while there are errors, `W-PRODUCT-NOT-OK` or `W-POSTER-STALE`, or without a snapshot.

## Do not

- Do not copy a number out of a study into the poster.
- Do not edit a study from the poster.
- Do not reuse a poster folder for another event when the printed one should stay reproducible; make another folder.
