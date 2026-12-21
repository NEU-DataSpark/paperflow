/** Where output goes. Tests pass their own so nothing touches the real terminal. */
export interface Io {
  out: (text: string) => void
  err: (text: string) => void
}

export const stdIo: Io = {
  out: (text) => process.stdout.write(text),
  err: (text) => process.stderr.write(text),
}
