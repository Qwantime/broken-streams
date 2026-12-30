import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { cases } from '../index.js'
import { server } from '../server.js'

let url
before(() => new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => { url = `http://127.0.0.1:${server.address().port}`; resolve() })
}))
after(() => server.close())

test('each HTTP route serves its bytes or drops the connection as specified', async () => {
  for (const one of cases) {
    const response = await fetch(`${url}/${one.name}/v1/chat/completions`, { method: 'POST', body: '{}' })
    assert.equal(response.status, 200, one.name)
    assert.equal(response.headers.get('content-type'), one.type ?? 'text/event-stream', one.name)
    const bytes = []
    const consume = async () => {
      for await (const part of response.body) bytes.push(part)
    }
    if (one.reset) await assert.rejects(consume(), undefined, one.name)
    else await consume()
    assert.deepEqual(Buffer.concat(bytes), Buffer.from(one.body), one.name)
  }
})

test('/ lists the cases with the right answers', async () => {
  assert.deepEqual(await (await fetch(url)).json(), JSON.parse(JSON.stringify(cases)))
})

test('an unknown case is a 404', async () => {
  assert.equal((await fetch(`${url}/nothing/v1/chat/completions`, { method: 'POST' })).status, 404)
})

test('fixture names ignore query parameters', async () => {
  assert.equal((await fetch(url + '/?list=all')).status, 200)
  const one = cases.find(c => c.name === 'text')
  assert.equal(await (await fetch(url + '/text?stream=true')).text(), one.body)
})

test('port zero advertises the actual loopback URL', { timeout: 5000 }, async () => {
  const { spawn } = await import('node:child_process')
  const { once } = await import('node:events')
  const { fileURLToPath } = await import('node:url')
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url)), '0'])
  try {
    const [line] = await once(child.stdout, 'data')
    assert.match(line.toString(), /http:\/\/127\.0\.0\.1:[1-9]\d+\//)
  } finally {
    child.kill()
  }
})
