import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { cases, respond, run } from '../index.js'

const find = (name) => cases.find((one) => one.name === name)
const says = (answer) => async () => answer
const fails = async () => { throw new Error('Bad stream\nwith details') }
const call = (args, more) => ({ id: 'call_a', name: 'city_time', args, ...more })
const florianopolis = call({ city: 'Florianópolis' })

const problems = [
  ['text', says({ text: 'Florianópolis' }), undefined],
  ['text', says({ text: 'Florian' }), 'returned the text "Florian"'],
  ['text', says({ text: 'Florianópolis', calls: [florianopolis] }), 'returned the call city_time({"city":"Florianópolis"}) with the id call_a'],
  ['text', fails, 'failed: Bad stream'],
  ['call', says({ calls: [florianopolis] }), undefined],
  ['call', says({ calls: [] }), 'left out the call city_time({"city":"Florianópolis"}) with the id call_a'],
  ['call', says({ calls: [call({ city: 'Florian' })] }), 'returned the call city_time({"city":"Florian"}) with the id call_a'],
  ['call', says({ calls: [{ ...florianopolis, id: 'call_b' }] }), 'returned the call city_time({"city":"Florianópolis"}) with the id call_b'],
  ['call', says({ calls: [{ ...florianopolis, invalid: true }] }), 'called a good tool call invalid'],

  ['no-done', fails, undefined],
  ['call-no-id', says({ calls: [florianopolis] }), undefined],
  ['call-no-id', says({ calls: [{ ...florianopolis, id: '' }] }), 'returned a call without an id'],
  ['calls-with-one-index', says({ calls: [florianopolis] }), 'left out the call city_time({"city":"東京"}) with the id call_b'],
  ['calls-with-one-index', says({ calls: [florianopolis, call({}, { invalid: true })] }), undefined],

  ['cut-text', fails, undefined],
  ['cut-text', says({ text: 'Florianóp', end: 'length' }), undefined],
  ['cut-text', says({ text: 'Florianóp', end: 'stop' }), 'said that the answer is whole: stop'],
  ['cut-text', says({ text: 'Florianóp', end: 'other' }), 'unrecognized finish reason: other'],
  ['cut-text', says({ text: 'Florianóp' }), 'gave no error and no reason'],
  ['cut-second-call', says({ calls: [florianopolis], end: 'error' }), undefined],
  ['limit-in-call', says({ calls: [call({}, { name: 'write_file' })], end: 'length' }), 'returned a half-written call write_file({}) with the id call_a'],
  ['limit-in-call', says({ calls: [call('{"path":', { invalid: true })], end: 'length' }), undefined],
]

for (const [name, client, problem] of problems) {
  test(`${name}: ${problem ?? 'no problem'}`, async () => {
    assert.equal((await run(client, find(name))).problem, problem)
  })
}

test('an unknown reason is quiet but a false success is explicit', async () => {
  assert.equal((await run(says({ end: 'other' }), find('cut-text'))).quiet, true)
  assert.equal((await run(says({}), find('cut-text'))).quiet, true)
  assert.equal((await run(says({ end: 'stop' }), find('cut-text'))).quiet, undefined)
})

test('a client that never answers is reported', async () => {
  assert.equal((await run(() => new Promise(() => {}), find('text'), { timeout: 20 })).problem, 'gave no answer in 20 ms')
})

test('a client that decodes each piece on its own fails only on the smallest pieces', async () => {
  const client = async (fetch) => {
    let body = ''
    for await (const piece of (await fetch()).body) body += new TextDecoder().decode(piece)
    const text = [...body.matchAll(/"content":"(.*?)"/g)].map(([, part]) => part).join('')
    return { text }
  }
  assert.equal((await run(client, find('split-characters'))).size, 1)
})

test('the body arrives whole in pieces of any size', async () => {
  for (const one of cases.filter(({ reset }) => !reset)) {
    for (const size of [undefined, 211, 1]) assert.equal(await respond(one, size).text(), one.body.replace(/^\uFEFF/, ''))
  }
  await assert.rejects(respond(find('reset')).text(), /terminated/)
})

test('the README lists every case', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8')
  assert.ok(readme.includes(`\n${cases.length} streamed chat answers `))
  for (const { name, about, seen } of cases) {
    const row = readme.split('\n').find((line) => line.startsWith(`| \`${name}\` | ${about} |`))
    assert.ok(row && seen.every((url) => row.includes(url)), name)
  }
})

test('a duplicate does not replace a missing second call', async () => {
  const twice = says({ calls: [florianopolis, florianopolis] })
  for (const name of ['mixed-calls', 'calls-with-one-index']) {
    assert.match((await run(twice, find(name))).problem, /twice/)
  }
})

test('a rejected call cannot excuse a second, usable partial call', async () => {
  const client = says({ calls: [{ ...florianopolis, invalid: true }, call({ city: '東' }, { id: 'call_b' })], end: 'stop' })
  assert.match((await run(client, find('cut-second-call'))).problem, /half-written/)
})

test('the right text with an explicit failure is not a valid success', async () => {
  for (const end of ['length', 'error']) assert.ok((await run(says({ text: 'Florianópolis', end }), find('text'))).problem)
})

test('a client that skips the first event loses text on the BOM case', async () => {
  const first = find('bom').body.split('\n\n')[0]
  assert.ok(first.startsWith('\uFEFFdata: '))
  assert.ok(JSON.parse(first.slice(7)).choices[0].delta.content)
})

test('chunk sizes must make progress', () => {
  for (const size of [0, -1, NaN, 0.1, '1']) assert.throws(() => respond(find('text'), size), RangeError)
})

test('an error cannot hide a usable partial call', async () => {
  const client = says({ error: new Error('cut'), calls: [call({ city: '東' })] })
  assert.match((await run(client, find('cut-call'))).problem, /half-written/)
})

test('an error can accompany a complete first call on a cut stream', async () => {
  const client = says({ calls: [florianopolis], error: new Error('stream ended') })
  assert.deepEqual(await run(client, find('cut-second-call')), {})
})

test('parsed arguments are independent of key order', async () => {
  const write = (args) => call(args, { name: 'write_file' })
  const one = { ...find('call'), answer: { text: '', calls: [write({ path: 'prices.json', content: 'ok' })] } }
  assert.deepEqual(await run(says({ calls: [write({ content: 'ok', path: 'prices.json' })] }), one), {})
})

test('empty or malformed adapter results give a diagnostic', async () => {
  for (const value of [null, undefined, { calls: 'none' }, { calls: [null] }]) {
    assert.ok((await run(says(value), find('text'))).problem)
  }
  assert.deepEqual(await run(says({ text: 'Florianópolis', calls: null }), find('text')), {})
  assert.deepEqual(await run(says({ text: null, calls: [florianopolis] }), find('call')), {})
})

test('all four delivery sizes preserve the leading BOM bytes', async () => {
  const one = find('bom')
  const attempts = []
  const result = await run(async fetch => {
    const pieces = []
    for await (const piece of (await fetch()).body) pieces.push(piece)
    attempts.push(pieces.map(p => p.length))
    assert.deepEqual(Buffer.concat(pieces), Buffer.from(one.body))
    return one.answer
  }, one)
  assert.deepEqual(result, {})
  const n = Buffer.byteLength(one.body)
  assert.deepEqual(attempts, [n, 211, 37, 1].map(size =>
    Array.from({ length: Math.ceil(n / size) }, (_, i) => Math.min(size, n - i * size))))
})

test('both reset cases deliver their bytes and end with an error', async () => {
  for (const name of ['reset', 'reset-after-finish']) {
    const one = find(name)
    const chunks = []
    await assert.rejects(async () => {
      for await (const chunk of respond(one, 37).body) chunks.push(chunk)
    }, /terminated/)
    assert.deepEqual(Buffer.concat(chunks), Buffer.from(one.body))
  }
})

test('JSON arguments can come from another realm or a dictionary without a prototype', async () => {
  const { runInNewContext } = await import('node:vm')
  const city = florianopolis.args
  for (const args of [runInNewContext('({city: "Florianópolis"})'), Object.assign(Object.create(null), city)]) {
    assert.deepEqual(await run(says({ calls: [call(args)] }), find('call')), {})
    assert.ok((await run(says({ calls: [call(args)] }), find('cut-call'))).problem)
  }
})

test('byte readers receive all bytes, a clean EOF or the specified reset', async () => {
  for (const name of ['text', 'split-characters', 'empty-body', 'reset']) {
    const one = find(name)
    for (const size of [Infinity, 37, 1]) {
      const chunks = []
      const reader = respond(one, size).body.getReader({ mode: 'byob' })
      const drain = async () => {
        for (;;) {
          const { value, done } = await reader.read(new Uint8Array(19))
          if (done) break
          chunks.push(value)
        }
      }
      if (one.reset) await assert.rejects(drain(), /terminated/)
      else await drain()
      assert.deepEqual(Buffer.concat(chunks), Buffer.from(one.body))
    }
  }
})

test('valid cases check all documented tools before testing truncation', () => {
  const tools = cases.filter(c => c.group === 'valid').flatMap(c => c.answer.calls.map(call => call.name))
  assert.deepEqual([...new Set(tools)].sort(), ['city_time', 'list_cities', 'write_file'])
})

test('a server error after stop cannot count as a successful answer', async () => {
  const one = find('error-after-stop')
  assert.equal(one?.group, 'cut')
  assert.ok(one.body.indexOf('"stop"') >= 0 && one.body.indexOf('"error"') > one.body.indexOf('"stop"'))
  assert.ok((await run(says({ text: 'Florianópolis', end: 'stop' }), one)).problem)
})

test('a string flag cannot hide a partial call', async () => {
  const client = says({ calls: [call({ city: 'Florian' }, { invalid: 'false' })], end: 'stop' })
  assert.ok((await run(client, find('cut-call'))).problem)
})

test('a generated tool id must be a string', async () => {
  assert.ok((await run(says({ calls: [call(florianopolis.args, { id: 1 })] }), find('call-no-id'))).problem)
})
