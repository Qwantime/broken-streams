# broken-streams

69 streamed chat answers for testing OpenAI-compatible Chat Completions clients. The fixtures are synthetic. 63 include references to related reports or documentation. No model, API key or dependencies required.

What does your client do if the first tool call arrives intact and the response body ends halfway through the second? In [cut-second-call](#cut), a client can return the first call and report an error. Returning the second call as usable fails the test.

## Try it

From a checkout on Node.js 20 or later, run `node --test`. To see the difference between the example reader and a client that silently accepts a partial response, run this from the same directory.

```sh
node --input-type=module <<'JS'
import { cases, run } from './index.js'
import { read } from './client.js'

const one = cases.find(c => c.name === 'cut-second-call')
const readStream = async fetch => read(await fetch())
console.log(await run(readStream, one)) // {}
const silent = async fetch => {
  try { return await readStream(fetch) }
  catch { return { end: 'stop' } }
}
console.log((await run(silent, one)).problem) // said that the answer is whole: stop
JS
```

## Test your client

Use `npm install --save-dev ./path/to/broken-streams` with a local checkout. Replace `yourClient` below with an adapter for your client. Pass it the supplied fetch function, disable retries and stub all tools.

```js
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cases, run } from 'broken-streams'

for (const one of cases) {
  test(one.name, async () => {
    const result = await run(fetch => yourClient({ fetch }), one)
    assert.equal(result.problem, undefined)
  })
}
```

The injected `fetch` always returns the fixture. The runner tries the whole body, then chunks of 211, 37 and 1 byte. It stops at the first failure and returns the problem and chunk size. The default timeout is five seconds per attempt. A timeout does not cancel your client.

Return the text, the calls and the finish reason from the client as `{ text, calls, end }`. Each call has `{ id, name, args }` with parsed JSON arguments. Mark a rejected call with `invalid: true` only when the client reports it as unusable. If a client throws after handing over calls, return `{ calls, error }` so the runner can still check those calls. It cannot see calls hidden by a thrown exception. An adapter or network error can look like a rejected response. Check the valid cases first and inspect any unexpected exceptions.

The three tool shapes are `city_time({ city })`, `list_cities()` and `write_file({ path, content })`. Each named parameter takes a string. Record what the client would do without actually writing a file.

## Other languages

Run `node server.js 8080`. The local server lists all fixtures and expected results at `http://127.0.0.1:8080/`. Try `http://127.0.0.1:8080/cut-call/v1` as a base URL. The first path segment selects a fixture, regardless of the request body. Use this for playback. HTTP can combine chunks, so use the injected fetch for exact chunk sizes.

## How the runner scores a response

- **valid** (25) requires the expected text and calls without a reported failure. Call order does not matter. The runner checks IDs when provided and requires a nonempty ID when the fixture omits one.
- **odd** (23) allows a client to reject unusual input or return the expected answer.
- **cut** (21) ignores partial text and requires a thrown error, a reported failure or a recognized truncation reason such as `length`. An ambiguous reason like `other` alone fails this check.
- In every group, each usable call must match an expected call once. A partial or repeated call still fails if the client also reports an error.

[client.js](client.js) is a small example for these fixtures. It reads only the first choice and does not validate tool schemas. The groups describe this test suite's expectations.

## Cases

### valid

| Case | What comes | Related references |
|---|---|---|
| `text` | A plain answer. |  |
| `split-characters` | Characters of two, three and four bytes. The network can cut any of them in half. | [1jehuang/jcode#610](https://github.com/1jehuang/jcode/issues/610) |
| `crlf` | Lines end with `\r\n`, the default of sse-starlette. | [sse-starlette](https://github.com/sysid/sse-starlette/blob/main/sse_starlette/event.py), [Routstr/routstr-core#537](https://github.com/Routstr/routstr-core/issues/537) |
| `cr` | Lines end with a bare `\r`. | [QwenLM/qwen-code#21792](https://github.com/QwenLM/qwen-code/pull/21792) |
| `bom` | The stream starts with a byte order mark. | [quarkusio/quarkus#57658](https://github.com/quarkusio/quarkus/pull/57658), [langchain4j/langchain4j#7790](https://github.com/langchain4j/langchain4j/issues/7790) |
| `no-space` | `data:{…}` without a space after the colon. | [songquanpeng/one-api#2471](https://github.com/songquanpeng/one-api/pull/2471) |
| `comments` | Comment lines between events, sent to keep the connection open. | [OpenRouter docs](https://openrouter.ai/docs/api_reference/streaming) |
| `other-fields` | `event`, `id` and `retry` lines next to `data`. | [SSE spec](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream) |
| `empty-event` | An event with a name and no data. | [openclaw/openclaw#52802](https://github.com/openclaw/openclaw/issues/52802) |
| `two-data-lines` | One chunk written over two `data:` lines. | [Routstr/routstr-core#537](https://github.com/Routstr/routstr-core/issues/537) |
| `line-separators` | U+2028, U+2029 and U+0085 inside the text. None of them ends a line. | [AssemblyAI/assemblyai-python-sdk#341](https://github.com/AssemblyAI/assemblyai-python-sdk/issues/341) |
| `data-in-text` | The text itself has `data: ` in it. | [Mintplex-Labs/anything-llm#7014](https://github.com/Mintplex-Labs/anything-llm/issues/7014) |
| `repeating-text` | `1`, `10`, ` days`. A piece that starts like the one before it is still a new piece. | [QwenLM/qwen-code#19435](https://github.com/QwenLM/qwen-code/issues/19435) |
| `empty-choices` | The first chunk has no choices, only the content filter results of Azure. | [grafana/grafana-llm-app#1086](https://github.com/grafana/grafana-llm-app/issues/1086), [pydantic/pydantic-ai#9086](https://github.com/pydantic/pydantic-ai/issues/9086) |
| `usage-chunk` | The last chunk has no choices, only the token usage. | [openai/openai-agents-js#107](https://github.com/openai/openai-agents-js/issues/107) |
| `finish-twice` | The usage chunk repeats the finish reason. | [OpenRouter docs](https://openrouter.ai/docs/api_reference/streaming) |
| `finish-with-text` | The last piece of text and the finish reason share a chunk. | [Twigpine/zero#1472](https://github.com/Twigpine/zero/issues/1472) |
| `null-content` | `content` is `null` in the first chunk and next to `reasoning_content`. | [khoj-ai/khoj#1370](https://github.com/khoj-ai/khoj/issues/1370) |
| `empty-tool-calls` | `tool_calls: []` next to every piece of text. | [apache/hertzbeat#4681](https://github.com/apache/hertzbeat/issues/4681) |
| `call` | A tool call with its arguments in pieces. |  |
| `list-cities` | A call with a complete empty argument object. |  |
| `write-file` | A complete write_file call with both arguments. |  |
| `mixed-calls` | Two calls with their pieces mixed. | [pydantic/pydantic-ai#20406](https://github.com/pydantic/pydantic-ai/issues/20406) |
| `call-with-finish` | A whole call and the finish reason share a chunk. | [openai/openai-node#3320](https://github.com/openai/openai-node/issues/3320) |
| `text-with-call` | Text in the same chunk as the start of a call, and more text after it. | [spring-projects/spring-ai#7537](https://github.com/spring-projects/spring-ai/issues/7537) |

### odd

| Case | What comes | Related references |
|---|---|---|
| `no-done` | The stream closes after the finish reason, without `[DONE]`. | [decolua/9router#4356](https://github.com/decolua/9router/issues/4356), [huggingface/text-generation-inference#1896](https://github.com/huggingface/text-generation-inference/issues/1896) |
| `no-final-newline` | The last event has no newline after it. | [sashabaranov/go-openai#1157](https://github.com/sashabaranov/go-openai/issues/1157) |
| `no-finish-reason` | `[DONE]` comes, but no chunk has a finish reason. | [openclaw/openclaw#4298](https://github.com/openclaw/openclaw/issues/4298), [SaladDay/cc-switch-cli#621](https://github.com/SaladDay/cc-switch-cli/issues/621) |
| `null-fields` | Every field that has no value is sent as `null`. | [SeraphimSerapis/tool-eval-bench#11](https://github.com/SeraphimSerapis/tool-eval-bench/issues/11), [SeraphimSerapis/tool-eval-bench#12](https://github.com/SeraphimSerapis/tool-eval-bench/issues/12) |
| `null-delta` | The chunk with the finish reason has `delta: null`. | [BerriAI/litellm#57145](https://github.com/BerriAI/litellm/pull/57145), [pydantic/pydantic-ai#797](https://github.com/pydantic/pydantic-ai/issues/797) |
| `message-not-delta` | The last chunk has an empty `message` where `delta` should be. | [NousResearch/hermes-agent#171240](https://github.com/NousResearch/hermes-agent/issues/171240) |
| `content-parts` | `content` is a list while the model thinks, then a string. Mistral does this. | [Twigpine/zero#1472](https://github.com/Twigpine/zero/issues/1472) |
| `calls-without-index` | Two whole calls and no `index` on either. Gemini does this. | [Arize-ai/openinference#4885](https://github.com/Arize-ai/openinference/issues/4885), [openai/openai-agents-js#2116](https://github.com/openai/openai-agents-js/issues/2116) |
| `calls-with-one-index` | Two calls, both with `index: 0`. Ollama did this from 0.4.7 to 0.9. | [pydantic/pydantic-ai#11063](https://github.com/pydantic/pydantic-ai/issues/11063), [ollama/ollama#15497](https://github.com/ollama/ollama/issues/15497) |
| `call-index-from-1` | The first call has `index: 1`, because the text took 0. | [BerriAI/litellm#32759](https://github.com/BerriAI/litellm/issues/32759), [vercel/ai#18333](https://github.com/vercel/ai/issues/18333) |
| `call-repeats-name` | Every piece repeats the id and the name of the call. | [openai/openai-python#4420](https://github.com/openai/openai-python/issues/4420), [spring-projects/spring-ai#5974](https://github.com/spring-projects/spring-ai/issues/5974) |
| `call-name-in-pieces` | The name comes in two pieces: `city_`, then `time`. | [openai/openai-node#3272](https://github.com/openai/openai-node/issues/3272), [BerriAI/litellm#44553](https://github.com/BerriAI/litellm/pull/44553) |
| `call-empty-id-later` | The id and the name are empty strings in every piece but the first. | [langchain-ai/langchainjs#9237](https://github.com/langchain-ai/langchainjs/issues/9237) |
| `call-null-id-later` | The id and the name are `null` in every piece but the first. | [sgl-project/sglang#62798](https://github.com/sgl-project/sglang/pull/62798), [openai/openai-python#4406](https://github.com/openai/openai-python/issues/4406) |
| `call-continues-by-id` | Two calls with an index at the start. The rest of the first call has only its id. | [OpenRouterTeam/ai-sdk-provider#665](https://github.com/OpenRouterTeam/ai-sdk-provider/pull/665) |
| `calls-in-one-chunk` | One chunk holds two calls, each split into a name and its arguments. | [spring-projects/spring-ai#7422](https://github.com/spring-projects/spring-ai/issues/7422), [langchain-ai/langchain#36627](https://github.com/langchain-ai/langchain/issues/36627) |
| `call-no-id` | The call has no id. The next request needs one, so the client has to make it up or fail. | [spring-projects/spring-ai#7105](https://github.com/spring-projects/spring-ai/issues/7105), [CherryHQ/cherry-studio#23741](https://github.com/CherryHQ/cherry-studio/issues/23741) |
| `call-empty-id` | The id is an empty string. | [zed-industries/zed#65655](https://github.com/zed-industries/zed/issues/65655) |
| `call-arguments-object` | `arguments` is an object, not a string. | [xtekky/gpt4free#3527](https://github.com/xtekky/gpt4free/issues/3527) |
| `call-without-arguments` | The tool takes no arguments, and `arguments` is an empty string instead of `{}`. | [yetone/magpie#6832](https://github.com/yetone/magpie/issues/6832) |
| `call-then-stop` | The answer has a call, and the finish reason is `stop`. | [NVIDIA/TensorRT-LLM#22962](https://github.com/NVIDIA/TensorRT-LLM/issues/22962), [neondatabase/website#6891](https://github.com/neondatabase/website/issues/6891) |
| `call-after-finish` | A second call comes after the finish reason. | [BerriAI/litellm#56865](https://github.com/BerriAI/litellm/issues/56865), [anomalyco/opencode#67471](https://github.com/anomalyco/opencode/issues/67471) |
| `reset-after-finish` | The connection drops after the finish reason. | [BerriAI/litellm#55298](https://github.com/BerriAI/litellm/pull/55298) |

### cut

| Case | What comes | Related references |
|---|---|---|
| `cut-text` | The stream closes in the middle of the text. | [huggingface/chat-ui#2832](https://github.com/huggingface/chat-ui/issues/2832), [anomalyco/opencode#76218](https://github.com/anomalyco/opencode/issues/76218) |
| `cut-event` | The stream closes in the middle of an event. | [ranxianglei/billion-context#764](https://github.com/ranxianglei/billion-context/issues/764) |
| `cut-call` | The stream closes in the middle of the arguments. | [bytedance/deer-flow#8900](https://github.com/bytedance/deer-flow/issues/8900), [OpenRouterTeam/ai-sdk-provider#558](https://github.com/OpenRouterTeam/ai-sdk-provider/issues/558) |
| `cut-call-done` | The arguments stop in the middle, and then `[DONE]` comes. | [aaif-goose/goose#14062](https://github.com/aaif-goose/goose/issues/14062) |
| `cut-after-call` | The stream closes after a whole call, without a finish reason. There may have been more. | [langchain4j/langchain4j#7846](https://github.com/langchain4j/langchain4j/issues/7846) |
| `cut-before-arguments` | The stream closes after the name of the tool. Empty arguments aren’t `{}` here. | [spring-projects/spring-ai#7715](https://github.com/spring-projects/spring-ai/issues/7715) |
| `cut-second-call` | One call is whole, the next one is cut. | [pydantic/pydantic-ai#15961](https://github.com/pydantic/pydantic-ai/pull/15961) |
| `limit-in-text` | The token limit ends the text: the finish reason is `length`. |  |
| `limit-in-call` | The token limit ends the arguments. | [langchain-ai/langchainjs#11469](https://github.com/langchain-ai/langchainjs/issues/11469), [run-llama/llama_index#24102](https://github.com/run-llama/llama_index/issues/24102) |
| `error-after-stop` | The server reports an error after a stop reason and before the final marker. |  |
| `error-chunk` | An `error` object in the middle of the text. | [langchain-ai/langchain#41490](https://github.com/langchain-ai/langchain/issues/41490), [BerriAI/litellm#60498](https://github.com/BerriAI/litellm/pull/60498) |
| `error-with-choices` | The error sits next to a normal choice with `finish_reason: "error"`. | [OpenRouter docs](https://openrouter.ai/docs/api_reference/streaming) |
| `error-reason-only` | `finish_reason: "error"` and nothing else. | [tensorpass/aiconnect#2025](https://github.com/tensorpass/aiconnect/issues/2025) |
| `error-event` | The error comes in an event named `error`. | [lmstudio-ai/lmstudio-bug-tracker#2322](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/2322) |
| `error-string` | The only event has an `error` that is a string. | [huggingface/text-generation-inference#1896](https://github.com/huggingface/text-generation-inference/issues/1896) |
| `broken-chunk` | A chunk in the middle breaks off, and the next ones go on as if nothing happened. | [ranxianglei/billion-context#764](https://github.com/ranxianglei/billion-context/issues/764), [1jehuang/jcode#610](https://github.com/1jehuang/jcode/issues/610) |
| `html-page` | An HTML page with status 200. | [BerriAI/litellm#60498](https://github.com/BerriAI/litellm/pull/60498) |
| `json-error` | A JSON error with status 200. | [langchain-ai/langchain#40362](https://github.com/langchain-ai/langchain/issues/40362) |
| `empty-body` | Status 200 and an empty body. | [AstrBotDevs/AstrBot#12256](https://github.com/AstrBotDevs/AstrBot/issues/12256) |
| `only-done` | `[DONE]` and nothing before it. | [eminogrande/router#104](https://github.com/eminogrande/router/issues/104), [AstrBotDevs/AstrBot#12256](https://github.com/AstrBotDevs/AstrBot/issues/12256) |
| `reset` | The connection drops in the middle of the text. | [yetone/magpie#3197](https://github.com/yetone/magpie/issues/3197) |

## License

MIT
