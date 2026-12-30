#!/usr/bin/env node
// Serves the cases over HTTP, for clients that don't take a fetch and for other languages.
// The base URL of a case is http://127.0.0.1:8080/<case>/v1, and / lists all of them.
import { createServer } from 'node:http'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cases } from './cases.js'

export const server = createServer(async (request, response) => {
  request.resume()
  const name = request.url.split('?')[0].split('/')[1]
  const one = cases.find((other) => other.name === name)
  if (!one) {
    response.writeHead(name ? 404 : 200, { 'content-type': 'application/json' })
    return response.end(JSON.stringify(name ? { error: { message: `No case named ${name}` } } : cases))
  }
  response.writeHead(200, { 'content-type': one.type ?? 'text/event-stream' })
  const bytes = Buffer.from(one.body)
  for (let at = 0; at < bytes.length; at += 37) {
    response.write(bytes.subarray(at, at + 37))
    await new Promise(setImmediate)
  }
  if (one.reset) response.destroy()
  else response.end()
})

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 8080)
  server.listen(port, '127.0.0.1', () => console.log(`${cases.length} cases on http://127.0.0.1:${server.address().port}/`))
}
