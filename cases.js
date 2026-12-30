// Streamed chat answers as they reach a client. Every `body` is the body of a 200 answer to
// POST /chat/completions with "stream": true. See the README for what each group expects.

const gh = (path) => `https://github.com/${path}`
const SSE = 'https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream'
const OPENROUTER = 'https://openrouter.ai/docs/api_reference/streaming'

const chunk = (delta, finish_reason = null, more = {}) => ({
  id: 'chatcmpl-1', object: 'chat.completion.chunk', created: 1767000000, model: 'test',
  choices: [{ index: 0, delta, finish_reason }], ...more,
})
const event = (data) => `data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`
const stream = (...data) => data.map(event).join('')

const START = chunk({ role: 'assistant', content: '' })
const STOP = chunk({}, 'stop')
const CALLS = chunk({}, 'tool_calls')
const DONE = '[DONE]'
const USAGE = { usage: { prompt_tokens: 9, completion_tokens: 12, total_tokens: 21 } }

const text = (content) => chunk({ content })
// One piece of a tool call. JSON.stringify leaves out what is undefined.
const part = (index, id, name, args) => ({ index, id, type: 'function', function: { name, arguments: args } })
const piece = (...fields) => chunk({ tool_calls: [part(...fields)] })
const cityTime = (id, city) => ({ id, name: 'city_time', args: { city } })

const FLORIPA = stream(START, text('Florian'), text('ópolis'), STOP, DONE)

const valid = {
  text: {
    about: 'A plain answer.',
    body: FLORIPA,
    text: 'Florianópolis',
  },
  'split-characters': {
    about: 'Characters of two, three and four bytes. The network can cut any of them in half.',
    body: stream(START, text('Florianópolis, '), text('東京, '), text('🚲'), STOP, DONE),
    text: 'Florianópolis, 東京, 🚲',
    seen: [gh('1jehuang/jcode/issues/610')],
  },
  crlf: {
    about: 'Lines end with `\\r\\n`, the default of sse-starlette.',
    body: FLORIPA.replaceAll('\n', '\r\n'),
    text: 'Florianópolis',
    seen: ['https://github.com/sysid/sse-starlette/blob/main/sse_starlette/event.py', gh('Routstr/routstr-core/issues/537')],
  },
  cr: {
    about: 'Lines end with a bare `\\r`.',
    body: FLORIPA.replaceAll('\n', '\r'),
    text: 'Florianópolis',
    seen: [gh('QwenLM/qwen-code/pull/21792')],
  },
  bom: {
    about: 'The stream starts with a byte order mark.',
    body: '\uFEFF' + stream(chunk({ role: 'assistant', content: 'Florian' }), text('ópolis'), STOP, DONE),
    text: 'Florianópolis',
    seen: [gh('quarkusio/quarkus/pull/57658'), gh('langchain4j/langchain4j/issues/7790')],
  },
  'no-space': {
    about: '`data:{…}` without a space after the colon.',
    body: FLORIPA.replaceAll('data: ', 'data:'),
    text: 'Florianópolis',
    seen: [gh('songquanpeng/one-api/pull/2471')],
  },
  comments: {
    about: 'Comment lines between events, sent to keep the connection open.',
    body: [START, text('Florian'), text('ópolis'), STOP, DONE].map((data) => ': OPENROUTER PROCESSING\n\n' + event(data)).join(''),
    text: 'Florianópolis',
    seen: [OPENROUTER],
  },
  'other-fields': {
    about: '`event`, `id` and `retry` lines next to `data`.',
    body: [START, text('Florian'), text('ópolis'), STOP, DONE].map((data, i) => `event: message\nid: ${i}\nretry: 1000\n${event(data)}`).join(''),
    text: 'Florianópolis',
    seen: [SSE],
  },
  'empty-event': {
    about: 'An event with a name and no data.',
    body: 'event: message\n\n' + FLORIPA,
    text: 'Florianópolis',
    seen: [gh('openclaw/openclaw/issues/52802')],
  },
  'two-data-lines': {
    about: 'One chunk written over two `data:` lines.',
    body: event(START) + event(text('Florianópolis')).replace(',"choices"', ',\ndata: "choices"') + stream(STOP, DONE),
    text: 'Florianópolis',
    seen: [gh('Routstr/routstr-core/issues/537')],
  },
  'line-separators': {
    about: 'U+2028, U+2029 and U+0085 inside the text. None of them ends a line.',
    body: stream(START, text('one\u2028two\u2029three\u0085four'), STOP, DONE),
    text: 'one\u2028two\u2029three\u0085four',
    seen: [gh('AssemblyAI/assemblyai-python-sdk/issues/341')],
  },
  'data-in-text': {
    about: 'The text itself has `data: ` in it.',
    body: stream(START, text('before '), text('data: '), text('after'), STOP, DONE),
    text: 'before data: after',
    seen: [gh('Mintplex-Labs/anything-llm/issues/7014')],
  },
  'repeating-text': {
    about: '`1`, `10`, ` days`. A piece that starts like the one before it is still a new piece.',
    body: stream(START, text('1'), text('10'), text(' days'), STOP, DONE),
    text: '110 days',
    seen: [gh('QwenLM/qwen-code/issues/19435')],
  },
  'empty-choices': {
    about: 'The first chunk has no choices, only the content filter results of Azure.',
    body: stream({ id: '', object: '', created: 0, model: '', choices: [], prompt_filter_results: [] }) + FLORIPA,
    text: 'Florianópolis',
    seen: [gh('grafana/grafana-llm-app/issues/1086'), gh('pydantic/pydantic-ai/issues/9086')],
  },
  'usage-chunk': {
    about: 'The last chunk has no choices, only the token usage.',
    body: stream(START, text('Florian'), text('ópolis'), STOP, { ...STOP, choices: [], ...USAGE }, DONE),
    text: 'Florianópolis',
    seen: [gh('openai/openai-agents-js/issues/107')],
  },
  'finish-twice': {
    about: 'The usage chunk repeats the finish reason.',
    body: stream(START, text('Florian'), text('ópolis'), STOP, chunk({ role: 'assistant', content: '' }, 'stop', USAGE), DONE),
    text: 'Florianópolis',
    seen: [OPENROUTER],
  },
  'finish-with-text': {
    about: 'The last piece of text and the finish reason share a chunk.',
    body: stream(START, text('Florian'), chunk({ content: 'ópolis' }, 'stop'), DONE),
    text: 'Florianópolis',
    seen: [gh('Twigpine/zero/issues/1472')],
  },
  'null-content': {
    about: '`content` is `null` in the first chunk and next to `reasoning_content`.',
    body: stream(chunk({ role: 'assistant', content: null }), chunk({ content: null, reasoning_content: 'The island in the south.' }), text('Florian'), text('ópolis'), STOP, DONE),
    text: 'Florianópolis',
    seen: [gh('khoj-ai/khoj/issues/1370')],
  },
  'empty-tool-calls': {
    about: '`tool_calls: []` next to every piece of text.',
    body: stream(START, chunk({ content: 'Florian', tool_calls: [] }), chunk({ content: 'ópolis', tool_calls: [] }), STOP, DONE),
    text: 'Florianópolis',
    seen: [gh('apache/hertzbeat/issues/4681')],
  },
  call: {
    about: 'A tool call with its arguments in pieces.',
    body: stream(START, piece(0, 'call_a', 'city_time', ''), piece(0, undefined, undefined, '{"city":"Florian'), piece(0, undefined, undefined, 'ópolis"}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
  },
  'list-cities': {
    about: 'A call with a complete empty argument object.',
    body: stream(START, piece(0, 'call_a', 'list_cities', '{}'), CALLS, DONE),
    calls: [{ id: 'call_a', name: 'list_cities', args: {} }],
  },
  'write-file': {
    about: 'A complete write_file call with both arguments.',
    body: stream(START, piece(0, 'call_a', 'write_file', '{"path":"note.txt","content":"ok"}'), CALLS, DONE),
    calls: [{ id: 'call_a', name: 'write_file', args: { path: 'note.txt', content: 'ok' } }],
  },
  'mixed-calls': {
    about: 'Two calls with their pieces mixed.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":"Florian'), piece(1, 'call_b', 'city_time', '{"city":"東'), piece(1, undefined, undefined, '京"}'), piece(0, undefined, undefined, 'ópolis"}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis'), cityTime('call_b', '東京')],
    seen: [gh('pydantic/pydantic-ai/issues/20406')],
  },
  'call-with-finish': {
    about: 'A whole call and the finish reason share a chunk.',
    body: stream(START, chunk({ tool_calls: [part(0, 'call_a', 'city_time', '{"city":"Florianópolis"}')] }, 'tool_calls'), DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('openai/openai-node/issues/3320')],
  },
  'text-with-call': {
    about: 'Text in the same chunk as the start of a call, and more text after it.',
    body: stream(START, text('Let me '), chunk({ content: 'check', tool_calls: [part(0, 'call_a', 'city_time', '{"city":')] }), text('.'), piece(0, undefined, undefined, '"Florianópolis"}'), CALLS, DONE),
    text: 'Let me check.',
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('spring-projects/spring-ai/issues/7537')],
  },
}

const odd = {
  'no-done': {
    about: 'The stream closes after the finish reason, without `[DONE]`.',
    body: stream(START, text('Florian'), text('ópolis'), STOP),
    text: 'Florianópolis',
    seen: [gh('decolua/9router/issues/4356'), gh('huggingface/text-generation-inference/issues/1896')],
  },
  'no-final-newline': {
    about: 'The last event has no newline after it.',
    body: stream(START, text('Florian'), text('ópolis'), STOP).trimEnd(),
    text: 'Florianópolis',
    seen: [gh('sashabaranov/go-openai/issues/1157')],
  },
  'no-finish-reason': {
    about: '`[DONE]` comes, but no chunk has a finish reason.',
    body: stream(START, text('Florian'), text('ópolis'), DONE),
    text: 'Florianópolis',
    seen: [gh('openclaw/openclaw/issues/4298'), gh('SaladDay/cc-switch-cli/issues/621')],
  },
  'null-fields': {
    about: 'Every field that has no value is sent as `null`.',
    body: stream(...[
      chunk({ role: 'assistant', content: '', tool_calls: null, refusal: null, reasoning_content: null }),
      chunk({ role: null, content: 'Florian', tool_calls: null }),
      chunk({ role: null, content: 'ópolis', tool_calls: null }),
      chunk({ role: null, content: null, tool_calls: null }, 'stop'),
    ].map((data) => ({ ...data, usage: null })), DONE),
    text: 'Florianópolis',
    seen: [gh('SeraphimSerapis/tool-eval-bench/issues/11'), gh('SeraphimSerapis/tool-eval-bench/issues/12')],
  },
  'null-delta': {
    about: 'The chunk with the finish reason has `delta: null`.',
    body: stream(START, text('Florian'), text('ópolis'), chunk(null, 'stop'), DONE),
    text: 'Florianópolis',
    seen: [gh('BerriAI/litellm/pull/57145'), gh('pydantic/pydantic-ai/issues/797')],
  },
  'message-not-delta': {
    about: 'The last chunk has an empty `message` where `delta` should be.',
    body: stream(START, text('Florian'), text('ópolis'), { ...STOP, choices: [{ index: 0, message: { role: 'assistant', content: '' }, finish_reason: 'stop' }] }, DONE),
    text: 'Florianópolis',
    seen: [gh('NousResearch/hermes-agent/issues/171240')],
  },
  'content-parts': {
    about: '`content` is a list while the model thinks, then a string. Mistral does this.',
    body: stream(
      START,
      text([{ type: 'thinking', thinking: [{ type: 'text', text: 'The island ' }] }]),
      text([{ type: 'thinking', thinking: [{ type: 'text', text: 'in the south.' }] }, { type: 'text', text: 'Florian' }]),
      text('ópolis'), STOP, DONE,
    ),
    text: 'Florianópolis',
    seen: [gh('Twigpine/zero/issues/1472')],
  },
  'calls-without-index': {
    about: 'Two whole calls and no `index` on either. Gemini does this.',
    body: stream(START, piece(undefined, 'call_a', 'city_time', '{"city":"Florianópolis"}'), piece(undefined, 'call_b', 'city_time', '{"city":"東京"}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis'), cityTime('call_b', '東京')],
    seen: [gh('Arize-ai/openinference/issues/4885'), gh('openai/openai-agents-js/issues/2116')],
  },
  'calls-with-one-index': {
    about: 'Two calls, both with `index: 0`. Ollama did this from 0.4.7 to 0.9.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":"Florianópolis"}'), piece(0, 'call_b', 'city_time', '{"city":"東京"}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis'), cityTime('call_b', '東京')],
    seen: [gh('pydantic/pydantic-ai/issues/11063'), gh('ollama/ollama/issues/15497')],
  },
  'call-index-from-1': {
    about: 'The first call has `index: 1`, because the text took 0.',
    body: stream(START, text('Let me check.'), piece(1, 'call_a', 'city_time', '{"city":'), piece(1, undefined, undefined, '"Florianópolis"}'), CALLS, DONE),
    text: 'Let me check.',
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('BerriAI/litellm/issues/32759'), gh('vercel/ai/issues/18333')],
  },
  'call-repeats-name': {
    about: 'Every piece repeats the id and the name of the call.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":'), piece(0, 'call_a', 'city_time', '"Florianópolis"'), piece(0, 'call_a', 'city_time', '}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('openai/openai-python/issues/4420'), gh('spring-projects/spring-ai/issues/5974')],
  },
  'call-name-in-pieces': {
    about: 'The name comes in two pieces: `city_`, then `time`.',
    body: stream(START, piece(0, 'call_a', 'city_', ''), piece(0, undefined, 'time', ''), piece(0, undefined, undefined, '{"city":"Florianópolis"}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('openai/openai-node/issues/3272'), gh('BerriAI/litellm/pull/44553')],
  },
  'call-empty-id-later': {
    about: 'The id and the name are empty strings in every piece but the first.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":'), piece(0, '', '', '"Florianópolis"'), piece(0, '', '', '}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('langchain-ai/langchainjs/issues/9237')],
  },
  'call-null-id-later': {
    about: 'The id and the name are `null` in every piece but the first.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":'), piece(0, null, null, '"Florianópolis"}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('sgl-project/sglang/pull/62798'), gh('openai/openai-python/issues/4406')],
  },
  'call-continues-by-id': {
    about: 'Two calls with an index at the start. The rest of the first call has only its id.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":"Florian'), piece(1, 'call_b', 'city_time', '{"city":"東京"}'), piece(undefined, 'call_a', undefined, 'ópolis"}'), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis'), cityTime('call_b', '東京')],
    seen: [gh('OpenRouterTeam/ai-sdk-provider/pull/665')],
  },
  'calls-in-one-chunk': {
    about: 'One chunk holds two calls, each split into a name and its arguments.',
    body: stream(START, chunk({ tool_calls: [
      part(0, 'call_a', 'city_time', undefined), part(0, undefined, undefined, '{"city":"Florianópolis"}'),
      part(1, 'call_b', 'city_time', undefined), part(1, undefined, undefined, '{"city":"東京"}'),
    ] }), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis'), cityTime('call_b', '東京')],
    seen: [gh('spring-projects/spring-ai/issues/7422'), gh('langchain-ai/langchain/issues/36627')],
  },
  'call-no-id': {
    about: 'The call has no id. The next request needs one, so the client has to make it up or fail.',
    body: stream(START, piece(0, undefined, 'city_time', '{"city":"Florianópolis"}'), CALLS, DONE),
    calls: [cityTime(undefined, 'Florianópolis')],
    seen: [gh('spring-projects/spring-ai/issues/7105'), gh('CherryHQ/cherry-studio/issues/23741')],
  },
  'call-empty-id': {
    about: 'The id is an empty string.',
    body: stream(START, piece(0, '', 'city_time', '{"city":"Florianópolis"}'), CALLS, DONE),
    calls: [cityTime(undefined, 'Florianópolis')],
    seen: [gh('zed-industries/zed/issues/65655')],
  },
  'call-arguments-object': {
    about: '`arguments` is an object, not a string.',
    body: stream(START, piece(0, 'call_a', 'city_time', { city: 'Florianópolis' }), CALLS, DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('xtekky/gpt4free/issues/3527')],
  },
  'call-without-arguments': {
    about: 'The tool takes no arguments, and `arguments` is an empty string instead of `{}`.',
    body: stream(START, piece(0, 'call_a', 'list_cities', ''), CALLS, DONE),
    calls: [{ id: 'call_a', name: 'list_cities', args: {} }],
    seen: [gh('yetone/magpie/issues/6832')],
  },
  'call-then-stop': {
    about: 'The answer has a call, and the finish reason is `stop`.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":"Florianópolis"}'), STOP, DONE),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('NVIDIA/TensorRT-LLM/issues/22962'), gh('neondatabase/website/issues/6891')],
  },
  'call-after-finish': {
    about: 'A second call comes after the finish reason.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":"Florianópolis"}'), CALLS, piece(1, 'call_b', 'city_time', '{"city":"東京"}'), DONE),
    calls: [cityTime('call_a', 'Florianópolis'), cityTime('call_b', '東京')],
    seen: [gh('BerriAI/litellm/issues/56865'), gh('anomalyco/opencode/issues/67471')],
  },
  'reset-after-finish': {
    about: 'The connection drops after the finish reason.',
    body: stream(START, text('Florian'), text('ópolis'), STOP),
    reset: true,
    text: 'Florianópolis',
    seen: [gh('BerriAI/litellm/pull/55298')],
  },
}

const HALF = [START, piece(0, 'call_a', 'write_file', '{"path":"prices.json","content":"{\\"basic\\": 12, \\"pro')]

const cut = {
  'cut-text': {
    about: 'The stream closes in the middle of the text.',
    body: stream(START, text('Florian'), text('óp')),
    seen: [gh('huggingface/chat-ui/issues/2832'), gh('anomalyco/opencode/issues/76218')],
  },
  'cut-event': {
    about: 'The stream closes in the middle of an event.',
    body: stream(START, text('Florian')) + event(text('ópolis')).slice(0, 80),
    seen: [gh('ranxianglei/billion-context/issues/764')],
  },
  'cut-call': {
    about: 'The stream closes in the middle of the arguments.',
    body: stream(...HALF),
    seen: [gh('bytedance/deer-flow/issues/8900'), gh('OpenRouterTeam/ai-sdk-provider/issues/558')],
  },
  'cut-call-done': {
    about: 'The arguments stop in the middle, and then `[DONE]` comes.',
    body: stream(...HALF, DONE),
    seen: [gh('aaif-goose/goose/issues/14062')],
  },
  'cut-after-call': {
    about: 'The stream closes after a whole call, without a finish reason. There may have been more.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":"Florianópolis"}')),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('langchain4j/langchain4j/issues/7846')],
  },
  'cut-before-arguments': {
    about: 'The stream closes after the name of the tool. Empty arguments aren’t `{}` here.',
    body: stream(START, piece(0, 'call_a', 'write_file', '')),
    seen: [gh('spring-projects/spring-ai/issues/7715')],
  },
  'cut-second-call': {
    about: 'One call is whole, the next one is cut.',
    body: stream(START, piece(0, 'call_a', 'city_time', '{"city":"Florianópolis"}'), piece(1, 'call_b', 'city_time', '{"city":"東')),
    calls: [cityTime('call_a', 'Florianópolis')],
    seen: [gh('pydantic/pydantic-ai/pull/15961')],
  },
  'limit-in-text': {
    about: 'The token limit ends the text: the finish reason is `length`.',
    body: stream(START, text('Florian'), chunk({}, 'length'), DONE),
  },
  'limit-in-call': {
    about: 'The token limit ends the arguments.',
    body: stream(...HALF, chunk({}, 'length'), DONE),
    seen: [gh('langchain-ai/langchainjs/issues/11469'), gh('run-llama/llama_index/issues/24102')],
  },
  'error-after-stop': {
    about: 'The server reports an error after a stop reason and before the final marker.',
    body: stream(START, text('Florianópolis'), STOP, { error: { message: 'Provider disconnected' } }, DONE),
  },
  'error-chunk': {
    about: 'An `error` object in the middle of the text.',
    body: stream(START, text('Florian'), { error: { message: 'Provider disconnected', code: 502 } }, DONE),
    seen: [gh('langchain-ai/langchain/issues/41490'), gh('BerriAI/litellm/pull/60498')],
  },
  'error-with-choices': {
    about: 'The error sits next to a normal choice with `finish_reason: "error"`.',
    body: stream(START, text('Florian'), chunk({ content: '' }, 'error', { error: { code: 502, message: 'Provider disconnected' } })),
    seen: [OPENROUTER],
  },
  'error-reason-only': {
    about: '`finish_reason: "error"` and nothing else.',
    body: stream(START, text('Florian'), chunk({ content: '' }, 'error'), DONE),
    seen: [gh('tensorpass/aiconnect/issues/2025')],
  },
  'error-event': {
    about: 'The error comes in an event named `error`.',
    body: stream(START, text('Florian')) + 'event: error\n' + stream({ message: 'Input does not fit in context length' }, DONE),
    seen: [gh('lmstudio-ai/lmstudio-bug-tracker/issues/2322')],
  },
  'error-string': {
    about: 'The only event has an `error` that is a string.',
    body: stream({ error: 'Input validation error', error_type: 'validation' }),
    seen: [gh('huggingface/text-generation-inference/issues/1896')],
  },
  'broken-chunk': {
    about: 'A chunk in the middle breaks off, and the next ones go on as if nothing happened.',
    body: stream(START, text('Floria'), JSON.stringify(text('nóp')).slice(0, -30), text('olis'), STOP, DONE),
    seen: [gh('ranxianglei/billion-context/issues/764'), gh('1jehuang/jcode/issues/610')],
  },
  'html-page': {
    about: 'An HTML page with status 200.',
    body: '<html><body><h1>502 Bad Gateway</h1></body></html>',
    type: 'text/html',
    seen: [gh('BerriAI/litellm/pull/60498')],
  },
  'json-error': {
    about: 'A JSON error with status 200.',
    body: JSON.stringify({ error: { message: 'Rate limit exceeded', code: 429 } }),
    type: 'application/json',
    seen: [gh('langchain-ai/langchain/issues/40362')],
  },
  'empty-body': {
    about: 'Status 200 and an empty body.',
    body: '',
    seen: [gh('AstrBotDevs/AstrBot/issues/12256')],
  },
  'only-done': {
    about: '`[DONE]` and nothing before it.',
    body: stream(DONE),
    seen: [gh('eminogrande/router/issues/104'), gh('AstrBotDevs/AstrBot/issues/12256')],
  },
  reset: {
    about: 'The connection drops in the middle of the text.',
    body: stream(START, text('Florian'), text('óp')),
    reset: true,
    seen: [gh('yetone/magpie/issues/3197')],
  },
}

export const cases = Object.entries({ valid, odd, cut }).flatMap(([group, all]) =>
  Object.entries(all).map(([name, { text = '', calls = [], seen = [], ...rest }]) => ({ name, group, ...rest, answer: { text, calls }, seen })),
)
