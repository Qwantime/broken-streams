// Reads a streamed chat answer and gets every case in this repository right.
// It has no dependencies, so copy what you need.

/** Reads the answer to a chat request. Sample reader for the first choice in these fixtures. */
export async function read(response) {
  if (!response.ok || !/event-stream/.test(response.headers.get('content-type'))) {
    throw new Error(`Expected a stream, got ${response.status}: ${(await response.text()).slice(0, 200)}`)
  }
  const whole = /^(stop|end_turn|tool[-_]?calls?|tool[-_]?use)$/i
  let text = ''
  let end
  let done = false
  const calls = []
  for await (const { name, data } of events(response.body)) {
    if (data === '[DONE]') {
      done = true
      break
    }
    const chunk = JSON.parse(data) // skipping a chunk that doesn't parse would leave a hole in the answer
    if (chunk.error || name === 'error') throw new Error(`The server failed: ${chunk.error?.message ?? chunk.error ?? data}`)
    const choice = chunk.choices?.[0]
    text += textOf(choice?.delta?.content)
    for (const part of choice?.delta?.tool_calls ?? []) add(calls, part)
    const reason = choice?.finish_reason
    if (reason === 'error') throw new Error('The server failed in the middle of the answer')
    if (reason && (!end || whole.test(end))) end = reason
  }

  if (!end && !(done && (text || calls.length))) throw new Error('The stream closed before the answer was finished')
  // With any other reason the answer is cut, and the last call may be half-written.
  if (end && !whole.test(end)) return { text, calls: [], end }
  return {
    text,
    calls: calls.map(({ id, name, args }) => {
      // Only list_cities has no parameters in these fixtures. Check your own tool schemas here.
      if (!args && name !== 'list_cities') throw new Error(`Missing arguments for ${name}`)
      return { id: id || `call_${crypto.randomUUID()}`, name, args: JSON.parse(args || '{}') }
    }),
    end: calls.length ? 'tool_calls' : 'stop',
  }
}

const textOf = (content) =>
  Array.isArray(content) ? content.map((part) => (part.type === 'text' ? part.text : '')).join('') : content ?? ''

/** Adds one piece of a tool call to the calls so far. */
function add(calls, { index, id, function: { name, arguments: args } = {} }) {
  let call
  if (index != null) call = calls.findLast((other) => other.index === index)
  else if (id) call = calls.find((other) => other.id === id)
  else call = calls.at(-1)
  // A new id with a name under the same index is a new call: some servers number every call 0.
  if (!call || (name && id && call.id && call.id !== id)) calls.push((call = { index, id: '', name: '', args: '' }))
  call.id ||= id ?? ''
  if (name && name !== call.name) call.name += name // some servers repeat the name, some send it in pieces
  call.args += typeof args === 'string' ? args : args ? JSON.stringify(args) : ''
}

/** The events of a text/event-stream body. */
export async function* events(body) {
  let name = ''
  let data = []
  for await (const line of lines(body)) {
    const [, field, value] = line.match(/^([^:]*):? ?(.*)$/s)
    if (field === 'data') data.push(value)
    if (field === 'event') name = value
    if (line) continue
    if (data.length) yield { name, data: data.join('\n') }
    name = ''
    data = []
  }
  // The spec drops an event with no empty line after it, but servers do forget the last newline.
  if (data.length) yield { name, data: data.join('\n') }
}

/** Lines end with \r\n, \n or \r, and with nothing else. */
async function* lines(body) {
  const decoder = new TextDecoder() // keeps half a character until the rest comes, and drops a byte order mark
  let rest = ''
  let afterCR = false
  for await (const bytes of body) {
    let text = decoder.decode(bytes, { stream: true })
    if (!text) continue
    if (afterCR && text[0] === '\n') text = text.slice(1) // the second half of \r\n
    afterCR = text.endsWith('\r')
    const parts = (rest + text).split(/\r\n|\n|\r/)
    rest = parts.pop()
    yield* parts
  }
  yield rest + decoder.decode()
}
