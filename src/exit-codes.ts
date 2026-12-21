/** Exit codes of the `paperflow` command. Skills and CI depend on these, so they are a contract. */
export const EXIT = {
  /** The command finished and found nothing wrong. */
  OK: 0,
  /** The command ran, but the study has errors (validation failed). */
  FAILED: 1,
  /** The command line was wrong: unknown command, missing argument. */
  USAGE: 2,
  /** Something went wrong inside paperflow, or the command is planned but not implemented. */
  INTERNAL: 3,
} as const

export type ExitCode = (typeof EXIT)[keyof typeof EXIT]
