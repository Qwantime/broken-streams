import assert from 'node:assert/strict'
import { test } from 'node:test'
import { read } from '../client.js'
import { cases, respond, run } from '../index.js'

for (const one of cases) {
  test(`client.js, ${one.group}: ${one.name}`, async () => {
    assert.deepEqual(await run(async (fetch) => read(await fetch()), one), {})
  })
}

test('client.js keeps the text when the token limit is reached', async () => {
  const one = cases.find(({ name }) => name === 'limit-in-text')
  assert.deepEqual(await read(respond(one)), { text: 'Florian', calls: [], end: 'length' })
})

test('a DONE marker cannot supply missing arguments', async () => {
  const { body } = cases.find(({ name }) => name === 'cut-before-arguments')
  for (const size of [Infinity, 1]) {
    await assert.rejects(read(respond({ body: body + 'data: [DONE]\n\n' }, size)), /arguments/)
  }
})

test('an explicit error after a finish reason still reaches the caller', async () => {
  const stream = (label) => cases.find(({ name }) => name === label).body
  for (const size of [Infinity, 1]) {
    await assert.rejects(read(respond({ body: stream('no-done') + stream('error-string') }, size)), /server failed/)
  }
})

test('a tool_use finish reason keeps the complete tool call', async () => {
  const one = cases.find(({ name }) => name === 'call')
  const body = one.body.replace('"finish_reason":"tool_calls"', '"finish_reason":"tool_use"')
  assert.notEqual(body, one.body)
  assert.deepEqual((await read(respond({ body }))).calls, one.answer.calls)
})
