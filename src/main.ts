import { Command, CommanderError } from "commander"

import pkg from "../package.json" with { type: "json" }
import { validateCommand } from "./commands/validate.ts"
import { EXIT, type ExitCode } from "./exit-codes.ts"
import { stdIo, type Io } from "./io.ts"

export type { Io } from "./io.ts"

/** Commands planned in docs/decisions.md that are not implemented yet. */
const PLANNED: Record<string, string> = {
  init: "Create the folder skeleton of a study",
  new: "Allocate an ID and write a template for a new object",
  verify: "Check all hashes (manifests, source copies, product outputs)",
  status: "Show verdicts, stale products, orphaned objects and unverified sources",
  get: "Show one object",
  ls: "List objects",
  refs: "Show what an object refers to",
  "used-by": "Show what refers to an object",
  trace: "Trace a number or object back to its sources",
  impact: "Show what a change to an object affects",
  link: "Add a reference between two objects",
  unlink: "Remove a reference between two objects",
  retire: "Mark an object retired",
  freeze: "Freeze the decision rule of a hypothesis",
  readme: "Write the study overview and the relationship graph",
  graph: "Write the relationship graph",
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
