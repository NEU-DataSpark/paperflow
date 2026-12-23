import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, posix, relative, resolve } from "node:path"
import { parse as parseYaml } from "yaml"

import { EXIT, type ExitCode } from "../exit-codes.ts"
import type { Io } from "../io.ts"

/** The published Paperflow Viewer image. `edge` follows `main`, so it is the one that is worth refreshing. */
export const DEFAULT_VIEWER_IMAGE = "ghcr.io/paperflow-org/paperflow-viewer:edge"
/** The viewer listens on this port inside the container. */
export const CONTAINER_PORT = 8080
/** A pulled image is refreshed on the next start when the last pull is older than this. */
export const UPDATE_INTERVAL_MS = 24 * 60 * 60 * 1000
/** The container has a fixed name, so a viewer that runs in the background can be stopped with `docker stop` or `podman stop`. */
export const containerName = (port: number): string => `paperflow-viewer-${port}`
export const RUNTIMES = ["docker", "podman"] as const
export type Runtime = (typeof RUNTIMES)[number]

export interface ViewerOptions {
  json?: boolean
  runtime?: string
  image?: string
  port?: string
  /** `--no-update` sets this to false. */
  update?: boolean
}

export interface SpawnResult {
  /** Exit status, or null when the process could not be started or was killed by a signal. */
  status: number | null
  stdout: string
  stderr: string
  /** Set when the program could not be started (for example it is not installed). */
  error?: string
}

/** Everything the command takes from the machine. Tests replace it, so no real container program, clock or home folder is touched. */
export interface ViewerEnv {
  env: Record<string, string | undefined>
  now: () => Date
  stateFile: string
  /** Run a program and wait. With `inherit` its output goes straight to the terminal (a pull shows progress, the viewer shows its log) and nothing is captured. */
  spawn: (command: string, args: readonly string[], options: { inherit: boolean }) => SpawnResult
}

export function defaultStateFile(env: Record<string, string | undefined>): string {
  return join(env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "paperflow", "viewer.json")
}

export const realViewerEnv: ViewerEnv = {
  env: process.env,
  now: () => new Date(),
  stateFile: defaultStateFile(process.env),
  spawn: (command, args, { inherit }) => {
    const result = spawnSync(command, [...args], inherit ? { stdio: "inherit" } : { encoding: "utf8" })
    return { status: result.status, stdout: result.stdout?.toString() ?? "", stderr: result.stderr?.toString() ?? "", error: result.error?.message }
  },
}

/** Last pull per container program and image: Docker and Podman keep separate image stores. */
interface State {
  pulls: Record<string, string>
}

const stateKey = (runtime: Runtime, image: string): string => `${runtime} ${image}`

function readState(env: ViewerEnv): State {
  try {
    const data = JSON.parse(readFileSync(env.stateFile, "utf8")) as Partial<State>
    if (data && typeof data.pulls === "object" && data.pulls) return { pulls: { ...data.pulls } }
  } catch {
    // A missing or damaged state file only means that no pull is known; the next start pulls again.
  }
  return { pulls: {} }
}

function writeState(env: ViewerEnv, state: State, io: Io): void {
  try {
    mkdirSync(dirname(env.stateFile), { recursive: true })
    writeFileSync(env.stateFile, `${JSON.stringify(state, null, 2)}\n`)
  } catch (error) {
    io.err(`paperflow: cannot record the pull time in ${env.stateFile}: ${(error as Error).message}\n`)
  }
}

class UsageError extends Error {}
class RuntimeError extends Error {}

function isRuntime(value: string): value is Runtime {
  return (RUNTIMES as readonly string[]).includes(value)
}

/** `--runtime`, then `PAPERFLOW_CONTAINER_RUNTIME`, then the first of Docker and Podman that works (`info` succeeds, so a stopped Docker daemon is skipped). */
function chooseRuntime(options: ViewerOptions, env: ViewerEnv): Runtime {
  const wanted = options.runtime ?? env.env.PAPERFLOW_CONTAINER_RUNTIME
  if (wanted) {
    if (!isRuntime(wanted)) throw new UsageError(`unknown container runtime "${wanted}": use docker or podman`)
    return wanted
  }
  const problems: string[] = []
  for (const runtime of RUNTIMES) {
    const result = env.spawn(runtime, ["info"], { inherit: false })
    if (result.status === 0) return runtime
    problems.push(result.error ? `${runtime}: not found` : `${runtime}: not usable`)
  }
  throw new RuntimeError(`no container runtime is available (${problems.join(", ")}); install Docker or Podman, or pass --runtime`)
}

const chooseImage = (options: ViewerOptions, env: ViewerEnv): string => options.image ?? env.env.PAPERFLOW_VIEWER_IMAGE ?? DEFAULT_VIEWER_IMAGE

function imagePresent(runtime: Runtime, image: string, env: ViewerEnv): boolean {
  return env.spawn(runtime, ["image", "inspect", image], { inherit: false }).status === 0
}

/** Pull the image and record the time. Returns an error message, or undefined when it worked. */
function pullImage(runtime: Runtime, image: string, env: ViewerEnv, io: Io, quiet: boolean): string | undefined {
  const result = env.spawn(runtime, ["pull", image], { inherit: !quiet })
  if (result.status !== 0) return result.error ?? (result.stderr.trim() || `${runtime} pull ${image} failed (exit ${result.status})`)
  const state = readState(env)
  state.pulls[stateKey(runtime, image)] = env.now().toISOString()
  writeState(env, state, io)
  return undefined
}

function lastPull(runtime: Runtime, image: string, env: ViewerEnv): string | undefined {
  return readState(env).pulls[stateKey(runtime, image)]
}

function isStale(pulledAt: string | undefined, env: ViewerEnv): boolean {
  const time = pulledAt ? Date.parse(pulledAt) : Number.NaN
  return Number.isNaN(time) || env.now().getTime() - time > UPDATE_INTERVAL_MS
}

function parsePort(value: string | undefined): number {
  const text = value ?? String(CONTAINER_PORT)
  const port = Number(text)
  if (!/^\d+$/.test(text) || port < 1 || port > 65535) throw new UsageError(`invalid port "${text}": use a number from 1 to 65535`)
  return port
}

/** Wrap a command so a usage problem (exit 2) and a missing runtime (exit 3) are reported the same way everywhere. */
function guarded(io: Io, body: () => ExitCode): ExitCode {
  try {
    return body()
  } catch (error) {
    if (error instanceof UsageError) {
      io.err(`paperflow: ${error.message}\n`)
      return EXIT.USAGE
    }
    if (error instanceof RuntimeError) {
      io.err(`paperflow: ${error.message}\n`)
      return EXIT.INTERNAL
    }
    throw error
  }
}

/**
 * A team file that several studies share lies outside the study folder, so the container cannot see it through the study mount.
 * It is mounted read-only at the path the CLI in the container resolves from `/study`, so `team: ../team/TEAM.yaml` works the same inside and outside.
 */
export function sharedTeamMount(study: string): { host: string; container: string } | undefined {
  const config = join(study, "STUDY.yaml")
  if (!existsSync(config)) return undefined
  let team: unknown
  try {
    team = (parseYaml(readFileSync(config, "utf8")) as { team?: unknown } | null)?.team
  } catch {
    return undefined
  }
  if (typeof team !== "string" || team.trim() === "") return undefined
  const rel = team.trim().replace(/\\/g, "/")
  const host = resolve(study, rel)
  const inside = relative(study, host)
  if (!inside.startsWith("..") || !existsSync(host)) return undefined
  return { host, container: posix.resolve("/study", rel) }
}

const json = (io: Io, value: unknown): void => io.out(`${JSON.stringify(value, null, 2)}\n`)

/** `paperflow viewer [study-dir]`: run Paperflow Viewer in a throwaway container until the session ends. */
export function viewerCommand(dir: string, options: ViewerOptions, io: Io, env: ViewerEnv = realViewerEnv): ExitCode {
  return guarded(io, () => {
    const port = parsePort(options.port)
    const study = resolve(dir)
    if (!existsSync(study) || !statSync(study).isDirectory()) throw new UsageError(`"${dir}" is not a folder`)
    if (!existsSync(join(study, "STUDY.yaml"))) io.err(`paperflow: warning: ${study} has no STUDY.yaml; the viewer will say that no study is attached\n`)

    const runtime = chooseRuntime(options, env)
    const image = chooseImage(options, env)

    // Pull when the image is missing (required), or when the last pull is more than a day old (best effort: a stale local copy still works offline).
    const present = imagePresent(runtime, image, env)
    const pulledAt = lastPull(runtime, image, env)
    let pulled = false
    if (!present) {
      const failure = pullImage(runtime, image, env, io, options.json === true)
      if (failure) {
        io.err(`paperflow: cannot pull ${image} with ${runtime}: ${failure}\n`)
        return EXIT.INTERNAL
      }
      pulled = true
    } else if (options.update !== false && isStale(pulledAt, env)) {
      const failure = pullImage(runtime, image, env, io, options.json === true)
      if (failure) io.err(`paperflow: warning: could not update ${image}, using the copy that is already here: ${failure}\n`)
      else pulled = true
    }

    const url = `http://localhost:${port}`
    // --rm deletes the container when it stops, the image is kept. --init forwards signals so Ctrl+C stops the viewer at once. SELinux labels are switched off for this container so a read-only mount of the study works without relabelling the study folder.
    const team = sharedTeamMount(study)
    const args = [
      "run",
      "--rm",
      "--init",
      "--name",
      containerName(port),
      "--security-opt",
      "label=disable",
      "-p",
      `127.0.0.1:${port}:${CONTAINER_PORT}`,
      "-v",
      `${study}:/study:ro`,
      ...(team ? ["-v", `${team.host}:${team.container}:ro`] : []),
      image,
    ]
    if (options.json) json(io, { runtime, image, study, url, container: containerName(port), pulled, ...(team ? { team: team.host } : {}) })
    else io.out(`Paperflow Viewer on ${url} (${runtime}, ${image}). Press Ctrl+C to stop (or run ${runtime} stop ${containerName(port)}); the container is deleted, the image stays.\n`)

    // Ctrl+C reaches this process and the container program together. Node must stay alive until the container program has stopped the container.
    const ignore = (): void => {}
    process.on("SIGINT", ignore)
    process.on("SIGHUP", ignore)
    let result: SpawnResult
    try {
      result = env.spawn(runtime, args, { inherit: true })
    } finally {
      process.off("SIGINT", ignore)
      process.off("SIGHUP", ignore)
    }
    if (result.error) {
      io.err(`paperflow: cannot run ${runtime}: ${result.error}\n`)
      return EXIT.INTERNAL
    }
    // 130, 137 and 143 are the viewer stopped by Ctrl+C, `stop` or a termination signal: a normal end of the session.
    if (result.status === 0 || result.status === 130 || result.status === 137 || result.status === 143) return EXIT.OK
    io.err(`paperflow: ${runtime} run exited with ${result.status}\n`)
    return EXIT.INTERNAL
  })
}

/** `paperflow viewer update`: pull the image now. */
export function viewerUpdateCommand(options: ViewerOptions, io: Io, env: ViewerEnv = realViewerEnv): ExitCode {
  return guarded(io, () => {
    const runtime = chooseRuntime(options, env)
    const image = chooseImage(options, env)
    const failure = pullImage(runtime, image, env, io, options.json === true)
    if (failure) {
      io.err(`paperflow: cannot pull ${image} with ${runtime}: ${failure}\n`)
      return EXIT.INTERNAL
    }
    const pulledAt = lastPull(runtime, image, env)
    if (options.json) json(io, { runtime, image, pulledAt })
    else io.out(`Updated ${image} (${runtime}).\n`)
    return EXIT.OK
  })
}

/** `paperflow viewer remove`: delete the pulled image and forget the pull time. */
export function viewerRemoveCommand(options: ViewerOptions, io: Io, env: ViewerEnv = realViewerEnv): ExitCode {
  return guarded(io, () => {
    const runtime = chooseRuntime(options, env)
    const image = chooseImage(options, env)
    const present = imagePresent(runtime, image, env)
    if (present) {
      const result = env.spawn(runtime, ["image", "rm", image], { inherit: false })
      if (result.status !== 0) {
        io.err(`paperflow: cannot remove ${image} with ${runtime}: ${result.error ?? (result.stderr.trim() || `exit ${result.status}`)}\n`)
        return EXIT.INTERNAL
      }
    }
    const state = readState(env)
    if (delete state.pulls[stateKey(runtime, image)]) writeState(env, state, io)
    if (options.json) json(io, { runtime, image, removed: present })
    else io.out(present ? `Removed ${image} (${runtime}).\n` : `${image} is not pulled with ${runtime}; nothing to remove.\n`)
    return EXIT.OK
  })
}

/** `paperflow viewer status`: what is pulled and whether the next start will refresh it. */
export function viewerStatusCommand(options: ViewerOptions, io: Io, env: ViewerEnv = realViewerEnv): ExitCode {
  return guarded(io, () => {
    const runtime = chooseRuntime(options, env)
    const image = chooseImage(options, env)
    const present = imagePresent(runtime, image, env)
    const pulledAt = lastPull(runtime, image, env) ?? null
    const updateDue = !present || isStale(pulledAt ?? undefined, env)
    if (options.json) json(io, { runtime, image, present, pulledAt, updateDue })
    else {
      io.out(`runtime: ${runtime}\nimage: ${image}\npulled: ${present ? "yes" : "no"}\nlast pull: ${pulledAt ?? "never"}\nnext start: ${updateDue ? "pulls the image" : "uses the local image"}\n`)
    }
    return EXIT.OK
  })
}
