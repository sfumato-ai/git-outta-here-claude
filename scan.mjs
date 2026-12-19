import { execFileSync, spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { eventCredit, hasCredit, isAgent, lineChecker } from "./policy.mjs"

const hash = /^[0-9a-f]{40}$/i
const zero = "0".repeat(40)
const patchOptions = [
  "--no-color", "--no-ext-diff", "--no-textconv", "--unified=0",
  "--find-renames=100%", "--ignore-submodules=all", "--dst-prefix=b/",
]

export function revisions(type, event) {
  let base, head
  if (type === "pull_request") {
    base = event.pull_request.base.sha
    head = event.pull_request.head.sha
  } else if (type === "merge_group") {
    base = event.merge_group.base_sha
    head = event.merge_group.head_sha
  } else if (type === "push") {
    if (event.deleted && event.after === zero) return null
    base = event.before
    head = event.after
  } else {
    throw Error("Expected a pull_request, merge_group or push event.")
  }
  if (!hash.test(head) || head === zero || !hash.test(base) || (base === zero && type !== "push"))
    throw Error("Missing or invalid Git revision.")
  if (base === zero) {
    // A new topic branch inherits history. Exclude everything already on the default branch.
    const primary = "refs/heads/" + event.repository.default_branch
    return { head, base: event.ref === primary ? null : primary }
  }
  return { base, head }
}

function git(cwd, env) {
  const options = { cwd, env, windowsHide: true }
  function run(...args) {
    return execFileSync("git", args, {
      ...options, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024,
    })
  }
  async function* lines(...args) {
    const child = spawn("git", args, { ...options, stdio: ["ignore", "pipe", "ignore"] })
    const done = new Promise(resolve => {
      child.once("error", () => resolve(false))
      child.once("close", code => resolve(code === 0))
    })
    try {
      yield* createInterface({ input: child.stdout, crlfDelay: Infinity })
      if (!await done) throw Error("Git could not read the patch.")
    } finally {
      if (child.exitCode === null) child.kill()
    }
  }
  return { run, lines }
}

async function addedCredit(lines, commit) {
  let file, number, check
  for await (const line of lines) {
    if (hash.test(line)) commit = line
    if (line.startsWith("diff --git ")) {
      file = undefined
      check = lineChecker()
    } else if (line.startsWith("+++ b/")) {
      const path = line.slice(6).trimEnd()
      file = /^[\w./ -]+$/.test(path) ? path : undefined
    } else if (line.startsWith("@@ ")) {
      number = Number(/ \+(\d+)/.exec(line)?.[1])
    } else if (line.startsWith("+") && number) {
      if (check(line.slice(1))) return { reason: "Added attribution", commit, file, line: number }
      number++
    }
  }
}

export async function inspect(repo, base, head) {
  const range = base ? base + ".." + head : head
  const log = repo.run("log", "-z", "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%P%x00%B", range, "--")
  const fields = log.split("\0")
  if (fields.pop() !== "" || fields.length % 7) throw Error("Incomplete Git metadata.")
  let merges = false
  for (let i = 0; i < fields.length; i += 7) {
    const [commit, author, email, committer, address, parents, message] = fields.slice(i, i + 7)
    if (!hash.test(commit)) throw Error("Bad commit record.")
    if (isAgent(author, email)) return { reason: "Commit author", commit }
    if (isAgent(committer, address)) return { reason: "Commit committer", commit }
    if (hasCredit(message)) return { reason: "Commit message", commit }
    merges ||= parents.includes(" ")
  }

  // Check intermediate patches too. A later cleanup must not hide an attributed earlier commit.
  const patches = repo.lines("log", "-p", "--root", "--no-merges", "--format=%H", ...patchOptions, range, "--")
  const match = await addedCredit(patches)
  if (match || !merges) return match
  // Check conflict resolutions without attributing upstream changes to the pull request.
  const from = base ? repo.run("merge-base", base, head).trim() : repo.run("mktree").trim()
  return addedCredit(repo.lines("diff", ...patchOptions, from, head, "--"), head)
}

export async function scan(type, event, url, token) {
  const rev = revisions(type, event)
  if (!rev) return
  const reason = eventCredit(event)
  if (reason) return { reason }

  // The runner never checks out a contributor's tree, loads a hook or runs a submitted script.
  const dir = mkdtempSync(join(tmpdir(), "git-outta-here-"))
  try {
    const env = {
      PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0", GIT_NO_REPLACE_OBJECTS: "1",
    }
    if (token) {
      const server = new URL(url)
      if (server.protocol !== "https:") throw Error("HTTPS required for GitHub.")
      env.GIT_CONFIG_COUNT = "1"
      env.GIT_CONFIG_KEY_0 = "http." + server.origin + "/.extraheader"
      env.GIT_CONFIG_VALUE_0 = "AUTHORIZATION: basic " + Buffer.from("x-access-token:" + token).toString("base64")
    }
    const repo = git(dir, env)
    repo.run("init", "--bare", "--template=", "--quiet")
    repo.run("remote", "add", "origin", url)
    const refs = [rev.head]
    if (rev.base) refs.push(rev.base + ":refs/scan/base")
    repo.run("fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--filter=blob:none", "origin", ...refs)
    return await inspect(repo, rev.base ? "refs/scan/base" : null, rev.head)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
