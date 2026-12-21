import pkg from "../package.json" with { type: "json" }
import { EXIT, type ExitCode } from "./exit-codes.ts"

/** Where output goes. Tests pass their own so nothing touches the real terminal. */
export interface Io {
  out: (text: string) => void
  err: (text: string) => void
}

/** Commands planned in docs/decisions.md. None is implemented yet. */
const PLANNED = ["init", "new", "validate", "verify", "status", "get", "ls", "refs", "used-by", "trace", "impact", "link", "unlink", "retire", "freeze", "readme", "graph"]

const HELP = `paperflow ${pkg.version}

Usage: paperflow <command> [options]

Manages the structure, references and checks of a research study.
It does not build products and does not interpret data files.

Planned commands (not implemented yet):
  ${PLANNED.join(", ")}

Options:
  -h, --help       Show this help
  -v, --version    Show the version

See docs/decisions.md for the design.
`

const stdIo: Io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
}

export function run(argv: readonly string[], io: Io = stdIo): ExitCode {
  const [first] = argv
  if (first === undefined || first === "-h" || first === "--help") {
    io.out(HELP)
    return EXIT.OK
  }
  if (first === "-v" || first === "--version") {
    io.out(`${pkg.version}\n`)
    return EXIT.OK
  }
  if (PLANNED.includes(first)) {
    io.err(`paperflow: '${first}' is planned but not implemented yet\n`)
    return EXIT.INTERNAL
  }
  io.err(`paperflow: unknown command '${first}'. Run 'paperflow --help'.\n`)
  return EXIT.USAGE
}
