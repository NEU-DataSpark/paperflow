# Paperflow documentation

Paperflow is a CLI plus a set of Skills for the construction process of basic research. This folder holds the product design documents. They start from people, not from features: who uses Paperflow, for what, and how we will know it works.

## Use cases

A use case describes one role going through one goal with the real commands, and ends with **expectation checks**: statements that must be true of the product. When the CLI, the Skills or the demo study change, a use case that no longer holds is a defect in one of the two, and we decide which.

| Use case | Role | Goal |
| --- | --- | --- |
| [UC-1 Read a study](use-cases/uc-1-reader.md) | **Reader**: someone who did not build the study and has to decide whether to rely on it | Find the key places, see what was claimed, what the evidence is, and how far to trust it |
| [UC-2 Drive a study](use-cases/uc-2-driver.md) | **Driver**: the person who moves the research forward, usually working with an LLM that follows the Skills | Move a study from a question to recorded verdicts, and keep it honest when things change |
| [UC-3 Author a paper](use-cases/uc-3-author.md) (draft) | **Author**: the person who turns one or more studies into a paper, usually working with an LLM that follows the Skills | Select hypotheses of any verdict, arrange the material, write each claim so that it leads back to the records, and keep the paper honest through review and revision |

The two roles meet at the same files. What the driver writes is what the reader reads, so UC-1 is the acceptance test for UC-2. The Author (UC-3) reads the studies the Driver recorded and never writes to them; a typesetting tool outside Paperflow turns the Author's records into a formatted paper.

## Ground rules shared by both use cases

- **Paperflow checks, it does not decide.** The CLI validates structure, hashes and references, manages links and generates overviews. It never builds a product and never computes or judges a verdict. A verdict is a record written by a named actor (`llm` or a person).
- **Every claim leads back.** A number in the report is a reference to a product cell, a product names its data and rules, a hypothesis names its sources. `paperflow trace` walks that chain.
- **The rule comes before the data.** A hypothesis carries a decision rule that is frozen before the data exists. Frozen late, or changed, it shows up as a warning.
- **Warnings are part of the result.** A study with zero errors and some warnings is a normal state. Each warning is either fixed or accepted and stated.

## The worked example

The examples use the sibling repository `paperflow-demo`: a small simulated study, `associativity`, that asks whether addition is associative in four number systems, with a 64-bit floating-point control that is expected to be refuted. The mathematical answers are known; the study exists to show the record chain. Command output quoted in the use cases was produced by the current CLI against that study, with the paperflow repository and `paperflow-demo` side by side:

```sh
cd paperflow-demo
node ../paperflow/dist/cli.mjs status .
```

Replace `node ../paperflow/dist/cli.mjs` with `paperflow` when the CLI is on `PATH`.
