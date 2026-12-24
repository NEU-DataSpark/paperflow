import { Command, CommanderError } from "commander"

import pkg from "../package.json" with { type: "json" }
import { assignCommand, scheduleCommand, teamCommand, type ScheduleOptions } from "./commands/schedule.ts"
import { graphCommand, readmeCommand, type GraphOptions, type ReadmeCommandOptions } from "./commands/graph.ts"
import { freezeCommand, initCommand, linkCommand, newCommand, retireCommand, unlinkCommand, waiveCommand, type EditOptions } from "./commands/edit.ts"
import { manifestCommand, sealCommand, type SealOptions } from "./commands/seal.ts"
import { verifyCommand, type VerifyOptions } from "./commands/verify.ts"
import { getCommand, impactCommand, linksCommand, lsCommand, statusCommand, traceCommand, type QueryOptions } from "./commands/query.ts"
import { paperExportCommand, paperInitCommand, paperItemCommand, paperNewCommand, paperSnapshotCommand, paperStatusCommand, paperValidateCommand, type PaperOptions } from "./commands/paper.ts"
import { posterExportCommand, posterInitCommand, posterSnapshotCommand, posterStatusCommand, posterValidateCommand, type PosterOptions } from "./commands/poster.ts"
import { validateCommand } from "./commands/validate.ts"
import { aiReviewImportCommand, aiReviewListCommand, aiReviewPromptCommand, aiReviewRunCommand, realAgentEnv, type AgentEnv, type AiReviewOptions } from "./commands/ai-review.ts"
import { realViewerEnv, viewerCommand, viewerRemoveCommand, viewerStatusCommand, viewerUpdateCommand, type ViewerEnv, type ViewerOptions } from "./commands/viewer.ts"
import { EXIT, type ExitCode } from "./exit-codes.ts"
import { stdIo, type Io } from "./io.ts"

export type { Io } from "./io.ts"

function buildProgram(io: Io, finish: (code: ExitCode) => void, viewerEnv: ViewerEnv, agentEnv: AgentEnv): Command {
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
  root(program.command("ls").description("List the objects of a study").option("--kind <kind>", "only this kind: source, hypothesis, innovation, question, dataset, rule, product or section")).action(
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
    .argument("<kind>", "source, hypothesis, innovation, question, dataset, rule, product or section")
    .argument("[study-dir]", "root of the study", ".")
    .option("--title <title>", "title (source, hypothesis, innovation, question, dataset, section)")
    .option("--hypothesis <id>", "the hypothesis an innovation or question belongs to")
    .option("--question <text>", "the question in full (default: the title)")
    .option("--approach <text>", "how a question will be studied")
    .option("--type <type>", "source type: paper, web, dataset, document, standard or other; innovation type: advance or new")
    .option("--url <url>", "address of a web source")
    .option("--name <name>", "name of a rule")
    .option("--kind <kind>", "kind of a product: stat, table, chart, matrix or text", "table")
    .option("--by <member>", "member ID of whoever drafted a hypothesis, innovation or question (required for those)")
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
      .option("--done <text>", "what the source did (prior work of an innovation)")
      .option("--difference <text>", "what the innovation does beyond it (prior work of an innovation)")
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
    .argument("<stage>", "innovation, questions, rule, data, products, verdict or report")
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
    .option("--without-innovation <reason>", "force past a missing innovation and record why")
    .option("--json", "print the result as JSON")
    .action((id: string, dir: string, o: EditOptions) => finish(freezeCommand(id, dir, o, io)))

  program
    .command("waive")
    .description("Record that a hypothesis is researched without an established innovation")
    .argument("<id>", "hypothesis ID")
    .argument("[study-dir]", "root of the study", ".")
    .requiredOption("--by <member>", "member ID of whoever decided it")
    .requiredOption("--reason <text>", "why the research goes ahead anyway")
    .option("--json", "print the result as JSON")
    .action((id: string, dir: string, o: EditOptions) => finish(waiveCommand(id, dir, o, io)))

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
      .option("--image <ref>", "image to use (default: PAPERFLOW_VIEWER_IMAGE, else ghcr.io/paperflow-org/paperflow-viewer:edge)")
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
  paperRoot(paper.command("snapshot").description("Record the hash of every study object and section the paper uses as the next version, then commit and tag it in Git"))
    .option("--force", "take the snapshot over uncommitted changes (it is marked dirty); nothing else is lifted")
    .option("--push", "push the branch and the new tag to the remote the current branch tracks")
    .option("--trailer <line>", "a trailer line for the snapshot commit, like 'Co-Authored-By: Name <mail>'; repeat for several", collect)
    .action((dir: string, o: PaperOptions) => finish(paperSnapshotCommand(dir, o, io)))
  paperRoot(paper.command("export").description("Write the index of locations and hashes that a typesetting tool reads"))
    .option("--out <file>", "write the index to a file instead of standard output")
    .action((dir: string, o: PaperOptions) => finish(paperExportCommand(dir, o, io)))
  paper
    .command("new")
    .description("Add a section to the outline, a review comment, a revision (the work towards the next snapshot) or an item of the open revision")
    .argument("<kind>", "section, review, revision or item")
    .argument("[paper-dir]", "root of the paper", ".")
    .option("--title <title>", "section title")
    .option("--kind <kind>", "section kind: abstract, introduction, related_work, methods, results, discussion, limitations, conclusion, appendix or other", "other")
    .option("--from <ref>", "take a study's report section as it is, like assoc:R-1 (without it the section has its own text)")
    .option("--overrides <ref>", "give the section its own text that replaces a study's report section, like assoc:R-2 (records the hash of that section)")
    .option("--parent <id>", "make the section a subsection of this one, like PS-2")
    .option("--after <id>", "place the section right after this one and its subsections, like PS-6 (without it the section goes last); the ID still counts up")
    .option("--on <version>", "review: the snapshot the comment is about, like v1")
    .option("--label <label>", "review: an anonymous label such as R1")
    .option("--gist <text>", "review: one line on what the comment says")
    .option("--concern <ref>", "review: an object or section the comment concerns; repeat for several", collect)
    .option("--reviewer <who>", "review: human or ai (a comment from an AI reviewer)", "human")
    .option("--agent <name>", "review: the program that played the AI reviewer, like claude (only with --reviewer ai)")
    .option("--comment <id>", "item: a review comment the item answers, like V-001; repeat for several, or leave out for a change no comment asked for", collect)
    .option("--reason <text>", "item: why the change is made (required)")
    .option("--visibility <v>", "item: public (the reason may be published) or internal (a record for the team); required")
    .option("--owner <member>", "item: the team member who does the work")
    .option("--json", "print the result as JSON")
    .action((kind: string, dir: string, o: PaperOptions) => finish(paperNewCommand(kind, dir, o, io)))
  paper
    .command("item")
    .description("Update an item of the open revision: its status, what it changed, its reason, visibility or owner")
    .argument("<id>", "the item, like A-1")
    .argument("[paper-dir]", "root of the paper", ".")
    .option("--status <status>", "planned, in_progress, done or dropped")
    .option("--change <ref>", "a study object or paper section the item changed, like assoc:Q-006 or PS-6; repeat for several (added to the list)", collect)
    .option("--reason <text>", "replace the reason")
    .option("--visibility <v>", "public or internal")
    .option("--owner <member>", "the team member who does the work")
    .option("--json", "print the result as JSON")
    .action((id: string, dir: string, o: PaperOptions) => finish(paperItemCommand(id, dir, o, io)))

  // The AI reviewer (battle test): AI reviewers defined in the team file review the latest snapshot, each alone, and each comment becomes a pending review record.
  const aiReview = paper.command("ai-review").description("Let the AI reviewers of the team file battle-test the latest snapshot: list them, write one's prompt, or run them, and record the comments")
  aiReview
    .command("list")
    .description("List the AI reviewers the paper's teams define (ai_reviewers in TEAM.yaml) and whether each reviewed the latest snapshot")
    .argument("[paper-dir]", "root of the paper", ".")
    .option("--json", "print the result as JSON")
    .action((dir: string, o: AiReviewOptions) => finish(aiReviewListCommand(dir, o, io)))
  aiReview
    .command("prompt")
    .description("Mode 1: print one reviewer's prompt, to run in an agent or chat yourself and bring back with import")
    .argument("[paper-dir]", "root of the paper", ".")
    .option("--reviewer <id>", "the AI reviewer, by its ID in the team file", collect)
    .option("--out <file>", "write the prompt to a file instead of standard output")
    .option("--again", "write it even when the reviewer already reviewed this snapshot")
    .option("--json", "print the result as JSON")
    .action((dir: string, o: AiReviewOptions) => finish(aiReviewPromptCommand(dir, o, io)))
  aiReview
    .command("run")
    .description("Mode 2: run each named reviewer's agent read-only with its own prompt, one after the other, and record its comments")
    .argument("[paper-dir]", "root of the paper", ".")
    .option("--reviewer <id>", "an AI reviewer to run, by its ID in the team file; repeat for several", collect)
    .option("--again", "run reviewers that already reviewed this snapshot once more (each reviews a snapshot once otherwise)")
    .option("--bin <path>", "the program to run instead of the reviewer's usual one (one --reviewer only)")
    .option("--timeout <minutes>", "stop an agent after this many minutes", "30")
    .option("--dry-run", "print the command each reviewer would run and record nothing")
    .option("--json", "print the result as JSON")
    .action((dir: string, o: AiReviewOptions) => finish(aiReviewRunCommand(dir, o, io, agentEnv)))
  aiReview
    .command("import")
    .description("Record the JSON answer of one reviewer's prompt that was run by hand (mode 1)")
    .argument("<answer-file>", "the answer, or - to read it from standard input")
    .argument("[paper-dir]", "root of the paper", ".")
    .option("--reviewer <id>", "the AI reviewer whose prompt was answered", collect)
    .option("--agent <name>", "the program that answered, like claude", "manual")
    .option("--again", "record it even when the reviewer already reviewed this snapshot")
    .option("--dry-run", "show what would be recorded and write nothing")
    .option("--json", "print the result as JSON")
    .action((file: string, dir: string, o: AiReviewOptions) => finish(aiReviewImportCommand(file, dir, o, io)))

  // A poster is a separate root (POSTER.yaml), one per poster, that reads one or more studies like a paper does.
  const poster = program.command("poster").description("Work on a poster that shows a chosen part of one or more studies (see docs/design/posters.md)")
  const posterRoot = (cmd: Command) => cmd.argument("[poster-dir]", "root of the poster", ".").option("--json", "print the result as JSON")
  posterRoot(poster.command("init").description("Create the folder skeleton of a poster, with four panels"))
    .option("--name <name>", "poster name (default: the folder name)")
    .option("--title <title>", "poster title (required)")
    .option("--subtitle <text>", "one line under the title")
    .option("--language <code>", "language of the poster", "en")
    .option("--event <text>", "where the poster is shown (free text)")
    .option("--author <name>", "an author for the header; repeat for several", collect)
    .option("--study <alias=path>", "a study the poster draws on; repeat for several", collect)
    .action((dir: string, o: PosterOptions) => finish(posterInitCommand(dir, o, io)))
  posterRoot(poster.command("validate").description("Check a poster and its references into the studies")).action((dir: string, o: PosterOptions) => finish(posterValidateCommand(dir, o, io)))
  posterRoot(poster.command("status").description("Show what a poster displays, what is not ok and what changed since the snapshot")).action((dir: string, o: PosterOptions) =>
    finish(posterStatusCommand(dir, o, io)),
  )
  posterRoot(poster.command("snapshot").description("Record the hash of everything the poster shows as the next version, then commit and tag it in Git"))
    .option("--force", "take the snapshot over uncommitted changes (it is marked dirty); nothing else is lifted")
    .option("--push", "push the branch and the new tag to the remote the current branch tracks")
    .option("--trailer <line>", "a trailer line for the snapshot commit, like 'Co-Authored-By: Name <mail>'; repeat for several", collect)
    .action((dir: string, o: PosterOptions) => finish(posterSnapshotCommand(dir, o, io)))
  posterRoot(poster.command("export").description("Write the index of panels, locations and hashes that a typesetting tool reads"))
    .option("--out <file>", "write the index to a file instead of standard output")
    .action((dir: string, o: PosterOptions) => finish(posterExportCommand(dir, o, io)))

  return program
}

export function run(argv: readonly string[], io: Io = stdIo, viewerEnv: ViewerEnv = realViewerEnv, agentEnv: AgentEnv = realAgentEnv): ExitCode {
  let code: ExitCode = EXIT.OK
  const program = buildProgram(io, (c) => (code = c), viewerEnv, agentEnv)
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
