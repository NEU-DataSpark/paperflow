import { Command, CommanderError } from "commander"

import pkg from "../package.json" with { type: "json" }
import { graphCommand, readmeCommand, type GraphOptions, type ReadmeCommandOptions } from "./commands/graph.ts"
import { getCommand, impactCommand, linksCommand, lsCommand, statusCommand, traceCommand, type QueryOptions } from "./commands/query.ts"
import { validateCommand } from "./commands/validate.ts"
import { EXIT, type ExitCode } from "./exit-codes.ts"
import { stdIo, type Io } from "./io.ts"

export type { Io } from "./io.ts"

/** Commands planned in docs/decisions.md that are not implemented yet. */
const PLANNED: Record<string, string> = {
  init: "Create the folder skeleton of a study",
  new: "Allocate an ID and write a template for a new object",
  verify: "Check all hashes (manifests, source copies, product outputs)",
  link: "Add a reference between two objects",
  unlink: "Remove a reference between two objects",
  retire: "Mark an object retired",
  freeze: "Freeze the decision rule of a hypothesis",
}

function buildProgram(io: Io, finish: (code: ExitCode) => void): Command {
  const program = new Command()
  program
    .name("paperflow")
    .description("Manages the structure, references and checks of a research study.\nIt does not build products and does not interpret data files.")
    .version(pkg.version, "-v, --version", "Show the version")
    .helpOption("-h, --help", "Show this help")
    .configureOutput({ writeOut: io.out, writeErr: io.err })
    .exitOverride()
    .allowExcessArguments(false)
    .addHelpText("after", "\nSee docs/decisions.md for the design.")

  program
    .command("validate")
    .description("Check a study and report issues")
    .argument("[study-dir]", "root of the study", ".")
    .option("--json", "print the issues as JSON")
    .option("--no-registry", "do not write .paperflow/registry.json")
    .action((dir: string, options: { json?: boolean; registry?: boolean }) => finish(validateCommand(dir, options, io)))

  program
    .command("graph")
    .description("Draw the relationship graph of a study (SVG overview or Mermaid)")
    .argument("[study-dir]", "root of the study", ".")
    .option("--format <format>", "svg (the main lineage) or mermaid (every reference)", "svg")
    .option("--out <file>", "write the graph to a file instead of standard output")
    .option("--check", "compare with the existing file and exit 1 when they differ; write nothing")
    .option("--json", "print the result as JSON")
    .action((dir: string, options: GraphOptions) => finish(graphCommand(dir, options, io)))

  program
    .command("readme")
    .description("Write the study overview README.md and graph.mmd into a folder")
    .argument("[study-dir]", "root of the study", ".")
    .requiredOption("--out-dir <dir>", "folder to write README.md and graph.mmd into")
    .option("--check", "compare with the existing files and exit 1 when they differ; write nothing")
    .option("--json", "print the result as JSON")
    .action((dir: string, options: ReadmeCommandOptions) => finish(readmeCommand(dir, options, io)))

  const root = (cmd: Command) => cmd.argument("[study-dir]", "root of the study", ".").option("--json", "print the result as JSON")

  root(program.command("status").description("Show recorded verdicts, stale products and objects that need attention")).action((dir: string, o: QueryOptions) => finish(statusCommand(dir, o, io)))
  root(program.command("ls").description("List the objects of a study").option("--kind <kind>", "only this kind: source, hypothesis, dataset, rule, product or section")).action(
    (dir: string, o: QueryOptions) => finish(lsCommand(dir, o, io)),
  )
  root(program.command("get").description("Show the metadata of one object").argument("<id>", "object ID")).action((id: string, dir: string, o: QueryOptions) => finish(getCommand(id, dir, o, io)))
  root(program.command("refs").description("Show what an object refers to").argument("<id>", "object ID")).action((id: string, dir: string, o: QueryOptions) =>
    finish(linksCommand("refs", id, dir, o, io)),
  )
  root(program.command("used-by").description("Show what refers to an object").argument("<id>", "object ID")).action((id: string, dir: string, o: QueryOptions) =>
    finish(linksCommand("used-by", id, dir, o, io)),
  )
  root(
    program.command("trace").description("Trace an object or a cell (P-001#key@column) back to its products, data, rules, hypotheses and sources").argument("<target>", "object ID or cell reference"),
  ).action((target: string, dir: string, o: QueryOptions) => finish(traceCommand(target, dir, o, io)))
  root(program.command("impact").description("Show what a change to an object affects").argument("<id>", "object ID")).action((id: string, dir: string, o: QueryOptions) =>
    finish(impactCommand(id, dir, o, io)),
  )

  for (const [name, description] of Object.entries(PLANNED)) {
    program
      .command(name)
      .description(`${description} (not implemented yet)`)
      .argument("[args...]")
      .option("--json", "print the result as JSON")
      .allowUnknownOption()
      .action(() => {
        io.err(`paperflow: '${name}' is planned but not implemented yet\n`)
        finish(EXIT.INTERNAL)
      })
  }
  return program
}

export function run(argv: readonly string[], io: Io = stdIo): ExitCode {
  let code: ExitCode = EXIT.OK
  const program = buildProgram(io, (c) => (code = c))
  if (argv.length === 0) {
    io.out(program.helpInformation())
    return EXIT.OK
  }
  try {
    program.parse([...argv], { from: "user" })
  } catch (error) {
    if (!(error instanceof CommanderError)) {
      io.err(`paperflow: internal error: ${(error as Error).message}\n`)
      return EXIT.INTERNAL
    }
    // Help and version are not failures; everything else Commander rejects is a wrong command line.
    return error.code === "commander.helpDisplayed" || error.code === "commander.version" || error.code === "commander.help" ? EXIT.OK : EXIT.USAGE
  }
  return code
}
