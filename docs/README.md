# Paperflow documentation

Paperflow is a CLI plus a set of Skills for the construction process of basic research. This folder holds the product design documents. They start from people, not from features: who uses Paperflow, for what, and how we will know it works.

## Use cases

A use case describes one role going through one goal with the real commands, and ends with **expectation checks**: statements that must be true of the product. When the CLI, the Skills or the demo study change, a use case that no longer holds is a defect in one of the two, and we decide which.

| Use case | Role | Goal |
| --- | --- | --- |
| [UC-1 Read a study](use-cases/uc-1-reader.md) | **Reader**: someone who did not build the study and has to decide whether to rely on it | Find the key places, see what was claimed, what the evidence is, and how far to trust it |
| [UC-2 Drive a study](use-cases/uc-2-driver.md) | **Driver**: the person who moves the research forward, usually working with an agent that follows the Skills | Move a study from a question to recorded verdicts, and keep it honest when things change |
| [UC-3 Author a paper](use-cases/uc-3-author.md) | **Author**: the person who turns one or more studies into a paper, usually working with an agent that follows the Skills | Select hypotheses of any verdict, arrange the material, write each claim so that it leads back to the records, and keep the paper honest through review and revision |
| [UC-4 Coordinate a team](use-cases/uc-4-team.md) | **Coordinator**: the person who shares the work of one or more studies among several people | Keep the team and each member's period as shared base data, assign each stage of each hypothesis to a member with a planned period, and read who finished what and when as a schedule and a gantt chart |

The two roles meet at the same files. What the driver writes is what the reader reads, so UC-1 is the acceptance test for UC-2. The Author (UC-3) reads the studies the Driver recorded and never writes to them; a typesetting tool outside Paperflow turns the Author's records into a formatted paper. The Coordinator (UC-4) adds who is in the team and who is planned to do what; the actors the Driver records are checked against that team, and the plan never changes a research record.

## Design proposals

A proposal describes a change that is not implemented yet. When it is implemented, what holds moves into the use cases and the proposal is removed.

| Proposal | Extends |
| --- | --- |
| [From review comments to the next version](design/review-revisions.md): a revision record per version, links from the paper to the study objects a comment changed, and Git commits and tags for earlier versions | UC-3, step 11 |
| [Posters](design/posters.md): a second kind of output, one root per poster, with panels that show a chosen part of one or more studies | A new output next to UC-3 |

## Ground rules shared by both use cases

- **Paperflow checks, it does not decide.** The CLI validates structure, hashes and references, manages links and generates overviews. It never builds a product and never records or changes a verdict; it only warns when a recorded verdict disagrees with the frozen rule. A verdict is a record written by a named actor: the ID of a member of the study's team, never a model.
- **Every claim leads back.** A number in the report is a reference to a product cell, a product names its data and rules, a hypothesis names its sources. `paperflow trace` walks that chain.
- **Research starts from something that has not been done.** Before a rule is frozen, existing work is searched and what is new is recorded as an innovation, `I-001`, that a person judged not done. It can be forced past, and the waiver stays visible.
- **A hypothesis is split into questions with the people involved.** What a claim needs to be tested (which separate studies, with which data) is a decision the Driver takes together with the agent, so it is recorded as visible objects, `Q-001`, `Q-002`, ..., between the hypothesis and the data. Each question has its own approach and data; a product may combine the results of several questions.
- **The rule comes before the data.** A hypothesis carries a decision rule that is frozen before the data exists; it lists the questions and has tests on each of them, so freezing it freezes the split. Frozen late, or changed, it shows up as a warning.
- **Warnings are part of the result.** A study with zero errors and some warnings is a normal state. Each warning is either fixed or accepted and stated.

## The worked example

The examples use the sibling repository `paperflow-demo`: a small simulated study, `associativity`, that asks whether addition is associative in four number systems, with a 64-bit floating-point control. The control hypothesis is split into two questions that are studied separately on the same triples (how often the two addition orders differ, and how large the differences are); their results are put side by side in one product. The mathematical answers are known; the study exists to show the record chain. Command output quoted in the use cases was produced by the current CLI against that study, with the paperflow repository and `paperflow-demo` side by side:

```sh
cd paperflow-demo
node ../paperflow/dist/cli.mjs status .
```

Replace `node ../paperflow/dist/cli.mjs` with `paperflow` when the CLI is on `PATH`.
