const bot = /^(?:claude|claude-code|anthropic|anthropics)\[bot\]$/i
const botEmail = /^(?:\d+\+)?(?:claude|claude-code|anthropic|anthropics)\[bot\]@users\.noreply\.github\.com$/i
const organization = /^[^@\s<>]+@(?:[\w-]+\.)*(?:anthropic\.com|claude\.ai)$/i
const model = /^(?:anthropic(?:['’]s)?[\s/:-]+)?claude(?:[\s-]+(?:code|opus|sonnet|haiku|fable|\d[\d.]*))+(?=$|[\s,.:;!()<>/-])/i
const trailer = /^(?:co[- ]?authored|authored|signed[- ]off|generated|written|assisted|ai[- ]assisted|developed|implemented)[- ]by\s*:\s*(.+)$/i
const credit = /^(?:this (?:file|code|pr|pull request) (?:was |is )?)?(?:auto[- ]?)?(?:generated|created|written|coded|authored|co-authored|implemented|developed|built|assisted)\s+(?:by|with|using)\s+(.+)$/i

export function isAgent(name = "", email = "") {
  const author = name.trim()
  const address = email.trim()
  return bot.test(author) || botEmail.test(address) || organization.test(address) ||
    model.test(author) || /^anthropic(?:s| pbc)?$/i.test(author)
}

function creditedAgent(value) {
  const label = value.replace(/^[*@_\x60]+/, "").replace(/^\[([^\]]+)\]\([^)]+\)/, "$1")
  const [, name, email] = /^([^<]*)<([^>]+)>/.exec(label) ?? []
  if (email) return isAgent(name, email)
  return isAgent(label) || isAgent("", label) || /^claude(?:[.!*_\x60]*(?:$|\s+\())/i.test(label)
}

// Only match a credit at the start of a line, never a product mention in prose or an import.
export function isCredit(line) {
  const text = line.trim().replace(/^(?:\/[/*]+|#+|--+|;+|<!--|\*+)\s*/, "")
    .replace(/^(?:[-+]\s+)?(?:🤖\uFE0F?\s*)?/, "").replace(/\s*(?:\*\/|-->)$/, "")
  const match = trailer.exec(text) ?? credit.exec(text)
  return match ? creditedAgent(match[1]) : /^(?:Claude-Code-Session:\s*)?https:\/\/claude\.ai\/code\/session_[\w-]+\/?$/i.test(text)
}

// Quoting a footer in a fenced example is different from signing a contribution with it.
export function lineChecker() {
  let fence
  return line => {
    const marker = /^\s*(\x60{3,}|~{3,})/.exec(line)?.[1]
    if (marker && !fence) fence = marker
    else if (fence && marker?.startsWith(fence)) fence = undefined
    else if (!fence) return isCredit(line)
    return false
  }
}

export function hasCredit(text = "") {
  return (text ?? "").split(/\r?\n/).some(lineChecker())
}

export function eventCredit(event) {
  const pr = event.pull_request
  if (bot.test(pr?.user?.login ?? event.sender?.login) || bot.test(event.pusher?.name)) return "Bot identity"
  if (hasCredit(pr?.title)) return "Pull request title"
  if (hasCredit(pr?.body)) return "Pull request description"
}
