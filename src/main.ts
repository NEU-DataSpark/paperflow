import { Command, CommanderError } from "commander"

import pkg from "../package.json" with { type: "json" }
import { assignCommand, scheduleCommand, teamCommand, type ScheduleOptions } from "./commands/schedule.ts"
import { graphCommand, readmeCommand, type GraphOptions, type ReadmeCommandOptions } from "./commands/graph.ts"
import { freezeCommand, initCommand, linkCommand, newCommand, retireCommand, unlinkCommand, type EditOptions } from "./commands/edit.ts"
import { manifestCommand, sealCommand, type SealOptions } from "./commands/seal.ts"
import { verifyCommand, type VerifyOptions } from "./commands/verify.ts"
import { getCommand, impactCommand, linksCommand, lsCommand, statusCommand, traceCommand, type QueryOptions } from "./commands/query.ts"
import { paperExportCommand, paperInitCommand, paperNewCommand, paperSnapshotCommand, paperStatusCommand, paperValidateCommand, type PaperOptions } from "./commands/paper.ts"
import { validateCommand } from "./commands/validate.ts"
import { realViewerEnv, viewerCommand, viewerRemoveCommand, viewerStatusCommand, viewerUpdateCommand, type ViewerEnv, type ViewerOptions } from "./commands/viewer.ts"
import { EXIT, type ExitCode } from "./exit-codes.ts"
import { stdIo, type Io } from "./io.ts"

export type { Io } from "./io.ts"

function buildProgram(io: Io, finish: (code: ExitCode) => void, viewerEnv: ViewerEnv): Command {
  const program = new Command()
  program
    .name("paperflow")
    .description("Manages the structure, references and checks of a research study.\nIt does not build products and does not interpret data files.")
    .version(pkg.version, "-v, --version", "Show the version")
    .helpOption("-h, --help", "Show this help")
    .configureOutput({ writeOut: io.out, writeErr: io.err })
    .exitOverride()
    .allowExcessArguments(false)
    // `viewer` and its subcommands take the same options; each must be read by the command it follows.
    .enablePositionalOptions()

  program
    .command("validate")
    .description("Check a study and report issues")
    .argument("[study-dir]", "root of the study", ".")
    .option("--json", "print the issues as JSON")
    .option("--no-registry", "do not write .paperflow/registry.json")
    .action((dir: string, options: { json?: boolean; registry?: boolean }) => finish(validateCommand(dir, options, io)))

  program
    .command("graph")
    .description("Draw the relationship graph of a study (SVG overview or Mermaid), or its schedule as a Mermaid gantt chart")
    .argument("[study-dir]", "root of the study", ".")
    .option("--format <format>", "svg (the main lineage), mermaid (every reference) or gantt (the schedule)", "svg")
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
  root(program.command("team").description("List the members of the study's team and when each is in it")).action((dir: string, o: ScheduleOptions) => finish(teamCommand(dir, o, io)))
  root(
    program
      .command("schedule")
      .description("Show who is assigned each stage of each hypothesis, when it is planned, and who finished it when")
      .option("--by <member>", "only the stages assigned to or recorded for this member"),
  ).action((dir: string, o: ScheduleOptions) => finish(scheduleCommand(dir, o, io)))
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

  program
    .command("verify")
    .description("Check every recorded hash (manifests, source copies, product outputs)")
    .argument("[study-dir]", "root of the study", ".")
    .option("--offline", "do not fail for files in external storage that are not on this machine; report them as not checked")
    .option("--json", "print the result as JSON")
    .action((dir: string, o: VerifyOptions) => finish(verifyCommand(dir, o, io)))

  program
    .command("manifest")
    .description("Write the manifest of a dataset: every file under raw/ and derived/ with its SHA-256, and dir_sha256")
    .argument("<dataset-id>", "dataset ID")
    .argument("[study-dir]", "root of the study", ".")
    .option("--json", "print the result as JSON")
    .action((id: string, dir: string, o: SealOptions) => finish(manifestCommand(id, dir, o, io)))

  program
    .command("seal")
    .description("Fill in the hash fields of a product envelope (or the copy hashes of a source) from the files, datasets and rules they describe")
    .argument("<id>", "product ID (P-001) or source ID (S-001)")
    .argument("[study-dir]", "root of the study", ".")
    .option("--json", "print the result as JSON")
    .action((id: string, dir: string, o: SealOptions) => finish(sealCommand(id, dir, o, io)))

  program
    .command("init")
    .description("Create the folder skeleton of a study")
    .argument("[study-dir]", "folder to create the study in", ".")
    .option("--name <name>", "study name (default: the folder name)")
    .option("--title <title>", "study title")
    .option("--language <code>", "language of the study", "en")
    .option("--purpose <text>", "one sentence on what the study is for")
    .option("--member <id>", "write TEAM.yaml with this member, who joins today (like alice)")
    .option("--member-name <name>", "full name of that member (default: the ID)")
    .option("--json", "print the result as JSON")
    .action((dir: string, o: EditOptions) => finish(initCommand(dir, o, io)))

  program
    .command("new")
    .description("Allocate an ID and write a template for a new object")
    .argument("<kind>", "source, hypothesis, question, dataset, rule, product or section")
    .argument("[study-dir]", "root of the study", ".")
    .option("--title <title>", "title (source, hypothesis, question, dataset, section)")
    .option("--hypothesis <id>", "the hypothesis a question belongs to")
    .option("--question <text>", "the question in full (default: the title)")
    .option("--approach <text>", "how a question will be studied")
    .option("--type <type>", "source type: paper, web, dataset, document, standard or other")
    .option("--url <url>", "address of a web source")
    .option("--name <name>", "name of a rule")
    .option("--kind <kind>", "kind of a product: stat, table, chart, matrix or text", "table")
    .option("--by <member>", "member ID of whoever drafted a hypothesis or question (required for those)")
    .option("--json", "print the result as JSON")
    .action((kind: string, dir: string, o: EditOptions) => finish(newCommand(kind, dir, o, io)))

  for (const name of ["link", "unlink"] as const) {
    program
      .command(name)
      .description(name === "link" ? "Add a reference from the first object to the second" : "Remove a reference from the first object to the second")
      .argument("<from>", "the object that declares the reference")
      .argument("<to>", "the object it refers to")
      .argument("[study-dir]", "root of the study", ".")
      .option("--role <role>", "role of a source (required for a hypothesis basis)")
      .option("--locator <text>", "where in the source")
      .option("--claim <text>", "what the source says (basis)")
      .option("--quote <text>", "verbatim excerpt of the source (basis)")
      .option("--json", "print the result as JSON")
      .action((from: string, to: string, dir: string, o: EditOptions) => finish((name === "link" ? linkCommand : unlinkCommand)(from, to, dir, o, io)))
  }

  program
    .command("retire")
    .description("Mark an object retired; its ID is never reused")
    .argument("<id>", "object ID or rule name")
    .argument("[study-dir]", "root of the study", ".")
    .option("--superseded-by <id>", "the object that replaces it")
    .option("--json", "print the result as JSON")
    .action((id: string, dir: string, o: EditOptions) => finish(retireCommand(id, dir, o, io)))

  program
    .command("assign")
    .description("Assign a stage of a hypothesis to a member and plan it, in PLAN.yaml")
    .argument("<hypothesis>", "hypothesis ID")
    .argument("<stage>", "questions, rule, data, products, verdict or report")
    .argument("[study-dir]", "root of the study", ".")
    .option("--to <member>", "member ID of the assignee (required for a new assignment)")
    .option("--start <date>", "planned first day, like 2027-01-04")
    .option("--due <date>", "planned last day")
    .option("--started <date>", "the day the work actually started")
    .option("--note <text>", "a short note on the assignment")
    .option("--json", "print the result as JSON")
    .action((hypothesis: string, stage: string, dir: string, o: ScheduleOptions) => finish(assignCommand(hypothesis, stage, dir, o, io)))

  program
    .command("freeze")
    .description("Freeze the decision rule of a hypothesis")
    .argument("<id>", "hypothesis ID")
    .argument("[study-dir]", "root of the study", ".")
    .requiredOption("--by <member>", "member ID of whoever froze the rule")
    .option("--json", "print the result as JSON")
    .action((id: string, dir: string, o: EditOptions) => finish(freezeCommand(id, dir, o, io)))

  // `viewer` has a default action (run the viewer) and subcommands that manage the image. A study folder that is named like a subcommand is written ./update.
  const viewer = program
    .command("viewer")
    .description("Show a study in Paperflow Viewer: run the published image in a throwaway Docker or Podman container")
    .argument("[study-dir]", "root of the study", ".")
    .option("--port <port>", "port on this machine (the viewer is reachable on localhost only)", "8080")
    .option("--no-update", "do not refresh a pulled image that is more than a day old")
  const containerOptions = (cmd: Command) =>
    cmd
      .option("--runtime <name>", "docker or podman (default: PAPERFLOW_CONTAINER_RUNTIME, else the first one that works)")
      .option("--image <ref>", "image to use (default: PAPERFLOW_VIEWER_IMAGE, else ghcr.io/neu-dataspark/paperflow-viewer:edge)")
      .option("--json", "print the result as JSON")
  containerOptions(viewer).action((dir: string, o: ViewerOptions) => finish(viewerCommand(dir, o, io, viewerEnv)))
  containerOptions(viewer.command("update").description("Pull the viewer image now")).action((o: ViewerOptions) => finish(viewerUpdateCommand(o, io, viewerEnv)))
  containerOptions(viewer.command("remove").description("Delete the pulled viewer image and forget when it was pulled")).action((o: ViewerOptions) => finish(viewerRemoveCommand(o, io, viewerEnv)))
  containerOptions(viewer.command("status").description("Show whether the viewer image is pulled and when it was last pulled")).action((o: ViewerOptions) =>
    finish(viewerStatusCommand(o, io, viewerEnv)),
  )

  // A paper is a separate root (PAPER.yaml) that reads one or more studies. Its commands live under `paper`, so `paperflow validate` keeps meaning a study.
  const paper = program.command("paper").description("Work on a paper that draws on one or more studies (see docs/use-cases/uc-3-author.md)")
  const paperRoot = (cmd: Command) => cmd.argument("[paper-dir]", "root of the paper", ".").option("--json", "print the result as JSON")
  const collect = (value: string, previous: string[] = []) => [...previous, value]
  paperRoot(paper.command("init").description("Create the folder skeleton of a paper"))
    .option("--name <name>", "paper name (default: the folder name)")
    .option("--title <title>", "paper title")
    .option("--language <code>", "language of the paper", "en")
    .option("--venue <text>", "where the paper is meant to go (free text)")
    .option("--study <alias=path>", "a study the paper draws on; repeat for several", collect)
    .option("--claim <text>", "the main claim of the paper in one sentence")
    .action((dir: string, o: PaperOptions) => finish(paperInitCommand(dir, o, io)))
  paperRoot(paper.command("validate").description("Check a paper and its references into the studies")).action((dir: string, o: PaperOptions) => finish(paperValidateCommand(dir, o, io)))
  paperRoot(paper.command("status").description("Show the scope, sections, review comments and snapshot of a paper")).action((dir: string, o: PaperOptions) => finish(paperStatusCommand(dir, o, io)))
  paperRoot(paper.command("snapshot").description("Record the hash of every study object and section the paper uses as the next version")).action((dir: string, o: PaperOptions) =>
    finish(paperSnapshotCommand(dir, o, io)),
  )
  paperRoot(paper.command("export").description("Write the index of locations and hashes that a typesetting tool reads"))
    .option("--out <file>", "write the index to a file instead of standard output")
    .action((dir: string, o: PaperOptions) => finish(paperExportCommand(dir, o, io)))
  paper
    .command("new")
    .description("Add a section to the outline or a review comment")
    .argument("<kind>", "section or review")
    .argument("[paper-dir]", "root of the paper", ".")
    .option("--title <title>", "section title")
    .option("--kind <kind>", "section kind: abstract, introduction, related_work, methods, results, discussion, limitations, conclusion, appendix or other", "other")
    .option("--from <ref>", "take a study's report section as it is, like assoc:R-1 (without it the section has its own text)")
    .option("--overrides <ref>", "give the section its own text that replaces a study's report section, like assoc:R-2 (records the hash of that section)")
    .option("--parent <id>", "make the section a subsection of this one, like PS-2")
    .option("--on <version>", "review: the snapshot the comment is about, like v1")
    .option("--label <label>", "review: an anonymous label such as R1")
    .option("--gist <text>", "review: one line on what the comment says")
    .option("--concern <ref>", "review: an object or section the comment concerns; repeat for several", collect)
    .option("--json", "print the result as JSON")
    .action((kind: string, dir: string, o: PaperOptions) => finish(paperNewCommand(kind, dir, o, io)))

  return program
}

export function run(argv: readonly string[], io: Io = stdIo, viewerEnv: ViewerEnv = realViewerEnv): ExitCode {
  let code: ExitCode = EXIT.OK
  const program = buildProgram(io, (c) => (code = c), viewerEnv)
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
