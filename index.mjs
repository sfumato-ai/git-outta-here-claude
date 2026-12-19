import { appendFileSync, readFileSync } from "node:fs"
import { scan } from "./scan.mjs"

const message = "we do not support anyone paying those 1984 pieces of shit"
const env = process.env

function summary(text) {
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text + "\n")
}

try {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"))
  const url = env.GITHUB_SERVER_URL + "/" + env.GITHUB_REPOSITORY + ".git"
  const hit = await scan(env.GITHUB_EVENT_NAME, event, url, env.INPUT_TOKEN)
  if (hit) {
    const where = [
      hit.reason, hit.commit?.slice(0, 12), hit.file && hit.file + ":" + hit.line,
    ].filter(Boolean).join(" · ")
    console.log("::error title=Claude or Anthropic attribution::" + message + "%0A" + where)
    summary("### " + message + "\n\n" + where)
    process.exitCode = 1
  } else {
    console.log("No Claude or Anthropic attribution found.")
  }
} catch {
  // Git errors may contain credentials, commit messages or workflow commands.
  const problem = "Scan incomplete. Check the event, contents: read permission and access to both revisions."
  console.log("::error title=Scan incomplete::" + problem)
  summary(problem)
  process.exitCode = 2
}
