import { renameSync, rmSync, writeFileSync } from "node:fs"

/**
 * Writes a file atomically: the content goes to a temporary file in the same directory first, then a rename replaces the target.
 * A reader never sees a half-written file, and a failed write leaves the old file as it was.
 */
export function writeAtomic(path: string, content: string | Uint8Array): void {
  const temporary = `${path}.${process.pid}.tmp`
  try {
    writeFileSync(temporary, content)
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}
