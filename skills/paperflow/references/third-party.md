# Bundled third-party Skills

Paperflow ships unmodified copies of public Skills for the method, the figures and the writing of a study and its paper. They live in `skills/third-party/` next to this Skill, each in its own folder, with the repository, commit, license and file hashes recorded in [UPSTREAM.yaml](../../third-party/UPSTREAM.yaml). Load one when a paperflow sub-skill sends you to it, or when the person asks for what it covers.

## Rules

- **Paperflow wins inside a study or a paper.** A bundled Skill gives the method; the paperflow sub-skill that sent you there decides where the result goes. The frozen rule, cell references, registered sources, hashed outputs and recorded actors always come first.
- **Do not edit the copies.** They are verbatim and hash-checked. To change what paperflow does with one, change the paperflow sub-skill that wraps it.
- **Check what a Skill needs before running it.** Read the `compatibility` field of its `SKILL.md`: some helper scripts need their own runtime and packages, some need network access, and two parts need an API key (marked below). Ask the person before installing packages or using a key; never write a key into a study.
- **A citation a Skill finds is not a source yet.** Register it with [register-source](../register-source/SKILL.md) and verify it before citing it.
- **Generated figures and text are outputs, not data.** A figure for a paper is a `chart` output recorded with its hash; numbers in prose stay cell references, whatever a writing Skill suggests.

## Which Skill for which step

| Step | Skill | Use it for | Needs |
| --- | --- | --- | --- |
| Sources | [citation-management](../../third-party/citation-management/SKILL.md) | Finding papers, turning a DOI into BibTeX, checking metadata and citations | Network (OpenAlex, Crossref, PubMed); no key |
| Analysis | [exploratory-data-analysis](../../third-party/exploratory-data-analysis/SKILL.md) | Profiling a dataset: missing values, outliers, units, leakage | Local |
| Analysis | [statistical-analysis](../../third-party/statistical-analysis/SKILL.md) | Test selection, assumption checks, effect sizes with intervals | Local |
| Analysis | [statistical-power](../../third-party/statistical-power/SKILL.md) | How many units are needed and what a small sample can show, before the rule is frozen | Local |
| Figures | [scientific-visualization](../../third-party/scientific-visualization/SKILL.md) | Honest encoding, uncertainty display, publisher figure profiles | Local |
| Figures | [matplotlib](../../third-party/matplotlib/SKILL.md) | Static figures for a paper with full control of every element | Local |
| Figures | [seaborn](../../third-party/seaborn/SKILL.md) | Quick statistical plots (distributions, relations, categories) | Local |
| Figures | [academic-plotting](../../third-party/academic-plotting/SKILL.md) | Data figures for ML papers; architecture diagrams | Data figures local; diagrams need a Gemini API key (`GEMINI_API_KEY`) |
| Diagrams | [markdown-mermaid-writing](../../third-party/markdown-mermaid-writing/SKILL.md) | Method, workflow and system diagrams as Mermaid text | Local; rendering needs Mermaid CLI |
| Paper | [scientific-writing](../../third-party/scientific-writing/SKILL.md) | Manuscript sections, reporting guidelines (CONSORT, STROBE, PRISMA), consistency checks | Local |
| Paper | [ml-paper-writing](../../third-party/ml-paper-writing/SKILL.md) | Papers for ML venues (NeurIPS, ICML, ICLR, ACL, AAAI, COLM) and their LaTeX templates | Local; its citation workflow uses the network |
| Paper | [systems-paper-writing](../../third-party/systems-paper-writing/SKILL.md) | Papers for systems venues (OSDI, NSDI, ASPLOS, SOSP) | Local |
| Paper | [venue-templates](../../third-party/venue-templates/SKILL.md) | Journal and conference formatting, LaTeX scaffolds, page and anonymity rules | Network to check the current rules |
| Paper | [humanizer](../../third-party/humanizer/SKILL.md) | Removing machine-sounding patterns from prose | Local |
| Review | [peer-review](../../third-party/peer-review/SKILL.md) | A self-check of a report section or a draft (claims against evidence), a structured review, planning the response to reviewers | Local |

[analyze-data](../analyze-data/SKILL.md) wraps the analysis and figure Skills, and [draft-hypothesis](../draft-hypothesis/SKILL.md) uses statistical-power before a rule is frozen. [write-section](../write-section/SKILL.md) uses scientific-writing, peer-review and humanizer for the study's own report; [write-paper](../write-paper/SKILL.md) and [revise-paper](../revise-paper/SKILL.md) say when to use the paper and review Skills.

## Updating

Change the commit or the list of skills in `UPSTREAM.yaml`, run `pnpm skills:sync` in the paperflow repository, read the diff of the copies, and update this page and the wrapping sub-skills in the same commit. `pnpm skills:check` and the test suite fail when a copy no longer matches its recorded hash.
