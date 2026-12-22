---
name: register-source
description: Register a reference in a paperflow study - create the source record, store a copy and its plain text, record its hash, extract verbatim quotes, check them, and set the verified record honestly. Use when the user gives a paper, web page, standard, dataset description or document to cite in a study, asks to add or verify a source, or when validate reports E-QUOTE, E-HASH-SRC, E-SRC-WEB, E-VERIFIED, W-UNVERIFIED or W-SRC-LINK-ONLY.
---

# Register a source

A source is a reference the study may cite. Registering means: a record, a stored copy if allowed, and quotes that can be checked against the copy. Paperflow checks the mechanics (hashes, quote present in the text); whether the source says what you claim is your reading, and you record who read it.

## Steps

1. `paperflow new source --type <paper|web|dataset|document|standard|other> --title "<title>" [--url <url>]`. It prints the ID and the path of `sources/S-00N/source.yaml`.
2. Fill `csl` (title, authors, year, container) and, for a web source, `url` and `accessed` (today's date). Both are required for `web` (`E-SRC-WEB`). To find a paper or take its metadata from a DOI, PubMed or arXiv record instead of typing it, use the bundled [citation-management](../../third-party/citation-management/SKILL.md) Skill; what it returns is still checked against the stored copy before the source is `verified`.
3. **Store a copy when the license allows it.** Put the original file in `sources/S-00N/` (`original.pdf`, `original.json`, ...) and a plain-text extract `text.txt` next to it. Record them:

   ```yaml
   copy: {file: original.pdf, text: text.txt}
   license_note: "Who owns it, the license, and that text.txt is a derivative extract"
   ```

   Then run `paperflow seal S-00N`: it reads the stored files and writes `sha256` (and `text_sha256`) into `copy`. Run it again after the stored files change. If you may not store it, leave `copy` out: the source is **link-only** (`W-SRC-LINK-ONLY`), its quotes cannot be checked and it cannot be marked `verified`.
4. **Quotes.** When a hypothesis or rule relies on a passage, copy the passage **verbatim** from `text.txt` into the `quote` of that `basis` entry (see `draft-hypothesis`). `E-QUOTE` fails when the quote is not in the stored text. Never fix a failure by editing the quote to match your claim; if the source does not say it, change the claim.
5. **The verified record.** Set it from what actually happened:
   - You only collected metadata or skimmed: `verified: {status: unverified, by: <member>, date: <today>, method: quote-check}`, where `<member>` is the member you work for.
   - You (or a person) read the relevant passages in the stored copy and the claims match: `verified: {status: verified, by: <member>, date: <today>, method: read}`, with the member ID of the person who read it or had you read it. Use `method: quote-check` only when the check was limited to confirming the quotes.
   - A source without a stored copy cannot be `verified` (`E-VERIFIED`). Say so to the user instead of working around it.
   - If the source later changes or the copy is replaced, set `status: stale`.
6. `paperflow validate --json`. `W-ORPHAN-S` is normal until something cites the source; `W-UNVERIFIED` appears only when something relies on it. Report remaining `W-UNVERIFIED` and `W-SRC-LINK-ONLY` warnings to the user as facts about the evidence base.

## Do not

- Do not invent bibliographic details. Leave a field out rather than guess it.
- Do not paraphrase inside `quote`. A quote is verbatim; put your reading in `claim`.
- Do not retire and re-create a source to change it; edit it, and let `E-HASH-SRC` tell you when the copy changed. Retire with `paperflow retire S-00N --superseded-by S-00M` only when it is replaced.
