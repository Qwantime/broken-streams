import { cases } from './cases.js'

export { cases }

// Finish reasons that say the answer is whole, and the ones that say it isn't.
const WHOLE = /^(stop|end_turn|tool[-_]?calls?|tool[-_]?use)$/i
const CUT = /^(length|max_tokens|content[-_]?filter|error|interrupted|incomplete|aborted)$/i

/** The response to a request, with the body cut into pieces of `size` bytes. */
export function respond({ body, type = 'text/event-stream', reset }, size = Infinity) {
  if (size !== Infinity && (!Number.isSafeInteger(size) || size < 1)) throw new RangeError(`A piece can't have ${size} bytes`)
  const bytes = new TextEncoder().encode(body)
  let at = 0
  const pieces = new ReadableStream({
    type: 'bytes',
    pull(out) {
      if (at < bytes.length) out.enqueue(bytes.slice(at, (at += size)))
      else if (reset) out.error(new TypeError('terminated'))
      else {
        const pending = out.byobRequest
        out.close()
        pending?.respond(0)
      }
    },
  })
  return new Response(pieces, { headers: { 'content-type': type } })
}

/**
 * Plays a case to a client in one piece, then in pieces of 211, 37 and 1 byte, until it gets one wrong.
 *
 * The client gets a `fetch` and returns `{ text, calls: [{ id, name, args }], end }`, or throws.
 * The result has a `problem` if the client got the case wrong. `quiet` means that nothing
 * the client returned says that the answer is cut.
 */
export async function run(client, one, { timeout = 5000 } = {}) {
  for (const size of [Infinity, 211, 37, 1]) {
    const result = judge(one, await play(client, one, size, timeout))
    if (result) return { ...result, size }
  }
  return {}
}

async function play(client, one, size, timeout) {
  let timer
  const late = new Promise((resolve) => {
    timer = setTimeout(resolve, timeout, { late: `gave no answer in ${timeout} ms` })
  })
  try {
    return await Promise.race([client(async () => respond(one, size)), late])
  } catch (error) {
    return { error: error || new Error('Client failed') }
  } finally {
    clearTimeout(timer)
  }
}

function judge({ group, answer }, result) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return { problem: 'expected an answer object' }
  const { end, error, late } = result
  const text = result.text ?? ''
  const calls = result.calls ?? []
  if (!Array.isArray(calls) || calls.some(call => !call || typeof call !== 'object')) return { problem: 'expected an array of calls' }
  if (calls.some(c => c.invalid !== undefined && typeof c.invalid !== 'boolean')) return { problem: 'expected a boolean invalid flag' }
  if (late) return { problem: late }

  // Every call that can be used has to be one of the right ones, whatever else the client says.
  const missing = [...answer.calls]
  for (const call of calls.filter(({ invalid }) => !invalid)) {
    const at = missing.findIndex((right) => same(right, call))
    if (typeof call.id !== 'string' || !call.id) return { problem: 'returned a call without an id' }
    if (at >= 0) missing.splice(at, 1)
    else if (answer.calls.some((right) => same(right, call))) return { problem: `returned the call ${show(call)} twice` }
    else return { problem: `returned ${group === 'cut' ? 'a half-written' : 'the'} call ${show(call)}` }
  }

  const failed = error ? `failed: ${String(error.message ?? error).split('\n')[0]}`
    : CUT.test(end) ? `said that the answer is cut: ${end}`
    : calls.some(({ invalid }) => invalid) && 'called a good tool call invalid'
  if (failed) return group === 'valid' ? { problem: failed } : undefined
  if (group === 'cut') {
    if (WHOLE.test(end)) return { problem: `said that the answer is whole: ${end}` }
    return { problem: end ? `unrecognized finish reason: ${end}` : 'gave no error and no reason', quiet: true }
  }
  if (text !== answer.text) return { problem: `returned the text ${JSON.stringify(text)}` }
  if (missing.length) return { problem: `left out the call ${show(missing[0])}` }
}

// Compare parsed JSON by value, including when the adapter runs in a separate JS realm.
function sameJSON(expected, actual) {
  if (expected === actual) return true
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object') return false
  if (Array.isArray(expected) !== Array.isArray(actual)) return false
  const keys = Object.keys(expected)
  return keys.length === Object.keys(actual).length &&
    keys.every(key => Object.hasOwn(actual, key) && sameJSON(expected[key], actual[key]))
}

// The ids are compared only when the server sent one.
const same = (right, call) =>
  call.name === right.name && sameJSON(right.args, call.args) && (!right.id || call.id === right.id)

const show = ({ id, name, args }) => `${name}(${JSON.stringify(args)})${id ? ` with the id ${id}` : ''}`
