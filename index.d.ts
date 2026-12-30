export interface Call {
  id?: string
  name: string
  args: unknown
  /** Set it when the client itself says that the call can't be used. */
  invalid?: boolean
}

export interface Answer {
  text?: string | null
  calls?: Call[] | null
  /** The finish reason, as the client reports it. */
  end?: string
  /** Report an error here if the client has already delivered any calls. */
  error?: Error
}

export interface Case {
  name: string
  group: 'valid' | 'odd' | 'cut'
  about: string
  body: string
  /** The content type, if it isn't text/event-stream. */
  type?: string
  /** The connection drops at the end of the body. */
  reset?: boolean
  /** For `cut`, text is ignored and calls list only the ones complete before truncation. */
  answer: { text: string; calls: Call[] }
  /** Related bug reports, fixes or documentation, if available. */
  seen: string[]
}

/** Gets a `fetch` that answers with the case. */
export type Client = (fetch: typeof globalThis.fetch) => Promise<Answer>

export interface Result {
  /** What the client got wrong, if anything. */
  problem?: string
  /** The client gave no error and no recognized finish reason. */
  quiet?: boolean
  /** The size of the pieces, in bytes, that showed the problem. */
  size?: number
}

export const cases: Case[]
/** The response to a request, with the body cut into pieces of `size` bytes. */
export function respond(one: Case, size?: number): Response
/** Plays a case to a client, in one piece and in pieces of 211, 37 and 1 byte. */
export function run(client: Client, one: Case, options?: { timeout?: number }): Promise<Result>
