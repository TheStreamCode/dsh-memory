/**
 * Memory, Host half.
 *
 * Gives the agent one `memory` tool for curated notes kept across sessions,
 * adds a bounded slice of relevant notes as prompt context, and serves
 * the Memory page through authenticated routes under /api/dsh-memory.
 *
 * Notes live in one readable JSON file under $DSH_HOME/storages. Nothing is
 * written into session logs, and no note is ever sent anywhere except to the
 * active model as part of the prompt.
 */

import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_MAX_ENTRIES,
  DEFAULT_MAX_INJECTED_CHARS,
  DEFAULT_MAX_TEXT_CHARS,
  MemoryError,
  createMemoryStore,
} from './lib/store.js'
import { createMemoryTool } from './lib/tool.js'

const ROUTE_PREFIX = '/api/dsh-memory'
const MAX_BODY_BYTES = 16 * 1024
const TOOL_NAME = 'memory'

export const inject = ['tools', 'systemPrompt', 'webServer']

/** Clamp an integer setting, falling back to the default when invalid. */
function boundedInt(value, fallback, min, max) {
  const number = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(number) || number < min || number > max) return fallback
  return number
}

/** Resolve the Session's committed working directory, with header fallback for older hosts. */
function sessionDirectory(ctx, session) {
  let workingDirectory
  try {
    workingDirectory = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined
  } catch {
    workingDirectory = undefined
  }
  if (session && workingDirectory && typeof workingDirectory.get === 'function') {
    try {
      const cwd = workingDirectory.get(session)
      if (typeof cwd === 'string' && cwd.trim().length > 0) return cwd.trim()
    } catch {
      // Fall back to the recorded original directory.
    }
  }
  const cwd = session?.header?.cwd
  return typeof cwd === 'string' && cwd.trim().length > 0 ? cwd.trim() : undefined
}

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

/** Read a bounded JSON request body without destroying the socket on overflow. */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    let tooLarge = false
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        tooLarge = true
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (tooLarge) {
        const error = new Error('body-too-large')
        error.code = 'body-too-large'
        reject(error)
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null'))
      } catch (error) {
        error.code = 'invalid-json'
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function httpStatus(error) {
  if (!(error instanceof MemoryError)) return 500
  if (error.code === 'not-found') return 404
  if (error.code === 'conflict' || error.code === 'limit') return 409
  return 400
}

/**
 * Register the memory tool, prompt context, and Memory page routes.
 * @param ctx - Host context exposing tools, systemPrompt, and webServer.
 * @param config - limits, injection switch, and style overrides from the patch row.
 */
export function apply(ctx, config = {}) {
  const maxEntriesPerScope = boundedInt(config?.maxEntriesPerScope, DEFAULT_MAX_ENTRIES, 1, 500)
  const maxTextChars = boundedInt(config?.maxTextChars, DEFAULT_MAX_TEXT_CHARS, 50, 2000)
  const maxInjectedChars = boundedInt(config?.maxInjectedChars, DEFAULT_MAX_INJECTED_CHARS, 0, 8000)
  const injectMemories = config?.injectMemories !== false

  const dshHome = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim()
    ? process.env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  const store = createMemoryStore({
    file: join(dshHome, 'storages', 'dsh-memory.json'),
    maxEntriesPerScope,
    maxTextChars,
    logger: ctx.logger,
  })

  let existingTool
  try {
    existingTool = typeof ctx.tools.get === 'function' ? ctx.tools.get(TOOL_NAME) : undefined
  } catch (error) {
    // A rootless lookup can fail before the registry is ready; registration below still tries.
    ctx.logger?.warn?.(`dsh-memory: could not inspect tool "${TOOL_NAME}" (${error?.code ?? 'lookup-error'})`)
  }
  if (existingTool !== undefined) {
    ctx.logger?.warn?.(`dsh-memory: tool "${TOOL_NAME}" is already registered; skipping`)
  } else {
    try {
      ctx.effect(() => ctx.tools.register(createMemoryTool(store, {
        resolveCwd: (session) => sessionDirectory(ctx, session),
      })), 'dsh-memory: memory tool')
    } catch (error) {
      ctx.logger?.warn?.(`dsh-memory: could not register tool "${TOOL_NAME}" (${error?.message ?? error})`)
    }
  }

  if (injectMemories) {
    // DSH materializes prompt contexts as sourced user-role snapshots, not as
    // system-prompt sections. Order 230 follows the built-in runtime contexts.
    ctx.effect(() => ctx.systemPrompt.context({
      name: 'memory:long-term',
      order: 230,
      // Saved text is literal data: never let it be parsed as a prompt variable.
      interpolate: false,
      required: true,
      text: (assembly) => store.injection(sessionDirectory(ctx, assembly?.session), maxInjectedChars),
    }), 'dsh-memory: prompt context')
  }

  async function route(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (!url.pathname.startsWith(ROUTE_PREFIX)) {
      sendJson(res, 404, { ok: false, error: 'not-found', message: 'Not found.' })
      return
    }
    const rest = url.pathname.slice(ROUTE_PREFIX.length).replace(/^\/+|\/+$/g, '')
    const parts = rest.split('/').filter(Boolean).map((part) => {
      try {
        return decodeURIComponent(part)
      } catch {
        return part
      }
    })

    if (parts.length === 1 && parts[0] === 'entries') {
      if (req.method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          entries: store.list(),
          limits: { maxEntriesPerScope, maxTextChars },
        })
        return
      }
      if (req.method === 'POST') {
        const body = await readJsonBody(req)
        if (!isRecord(body)) {
          sendJson(res, 400, { ok: false, error: 'invalid-body', message: 'Send a JSON object.' })
          return
        }
        const scope = body.scope ?? 'global'
        if (scope !== 'global' && scope !== 'workspace') {
          sendJson(res, 400, { ok: false, error: 'invalid-scope', message: 'scope must be "global" or "workspace".' })
          return
        }
        if (body.workspace !== undefined && typeof body.workspace !== 'string') {
          sendJson(res, 400, { ok: false, error: 'invalid-workspace', message: 'workspace must be a path string.' })
          return
        }
        if (body.workspaces !== undefined) {
          if (!Array.isArray(body.workspaces) || body.workspaces.some((workspace) => typeof workspace !== 'string')) {
            sendJson(res, 400, { ok: false, error: 'invalid-workspace', message: 'workspaces must be an array of path strings.' })
            return
          }
          if (body.workspace !== undefined) {
            sendJson(res, 400, { ok: false, error: 'invalid-workspace', message: 'Provide either workspace or workspaces, not both.' })
            return
          }
        }
        const result = await store.remember({
          text: body.text,
          kind: body.kind ?? 'fact',
          scope,
          ...(scope === 'workspace'
            ? (body.workspaces !== undefined ? { workspaces: body.workspaces } : { workspace: body.workspace })
            : {}),
          source: { origin: 'ui' },
        })
        sendJson(res, 200, { ok: true, entry: result.entry, duplicate: result.duplicate })
        return
      }
      sendJson(res, 405, { ok: false, error: 'method-not-allowed' }, { Allow: 'GET, POST' })
      return
    }

    if (parts.length === 2 && parts[0] === 'entries' && parts[1]) {
      const id = parts[1]
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req)
        if (!isRecord(body)) {
          sendJson(res, 400, { ok: false, error: 'invalid-body', message: 'Send a JSON object.' })
          return
        }
        const patch = {}
        if (Object.prototype.hasOwnProperty.call(body, 'text')) patch.text = body.text
        if (Object.prototype.hasOwnProperty.call(body, 'kind')) patch.kind = body.kind
        if (Object.prototype.hasOwnProperty.call(body, 'scope')) {
          if (body.scope !== 'global' && body.scope !== 'workspace') {
            sendJson(res, 400, { ok: false, error: 'invalid-scope', message: 'scope must be "global" or "workspace".' })
            return
          }
          patch.scope = body.scope
        }
        if (Object.prototype.hasOwnProperty.call(body, 'workspace')) {
          if (body.workspace !== null && typeof body.workspace !== 'string') {
            sendJson(res, 400, { ok: false, error: 'invalid-workspace', message: 'workspace must be a path string.' })
            return
          }
          patch.workspace = body.workspace
        }
        if (Object.prototype.hasOwnProperty.call(body, 'workspaces')) {
          if (body.workspaces !== null
            && (!Array.isArray(body.workspaces) || body.workspaces.some((workspace) => typeof workspace !== 'string'))) {
            sendJson(res, 400, { ok: false, error: 'invalid-workspace', message: 'workspaces must be an array of path strings.' })
            return
          }
          patch.workspaces = body.workspaces
        }
        if (Object.prototype.hasOwnProperty.call(patch, 'workspace')
          && Object.prototype.hasOwnProperty.call(patch, 'workspaces')) {
          sendJson(res, 400, { ok: false, error: 'invalid-workspace', message: 'Provide either workspace or workspaces, not both.' })
          return
        }
        const entry = await store.update(id, patch, { allowAll: true })
        sendJson(res, 200, { ok: true, entry })
        return
      }
      if (req.method === 'DELETE') {
        const entry = await store.forget(id, { allowAll: true })
        sendJson(res, 200, { ok: true, entry })
        return
      }
      sendJson(res, 405, { ok: false, error: 'method-not-allowed' }, { Allow: 'PATCH, DELETE' })
      return
    }

    sendJson(res, 404, { ok: false, error: 'not-found', message: 'Not found.' })
  }

  async function handle(req, res, peer) {
    if (peer?.principal?.kind !== 'owner') {
      sendJson(res, 403, {
        ok: false,
        error: 'owner-only',
        message: 'The Memory page and its API are available only to the owner of this DSH Host.',
      })
      return
    }
    try {
      await route(req, res)
    } catch (error) {
      if (res.writableEnded) return
      if (error?.code === 'body-too-large') {
        sendJson(res, 413, { ok: false, error: 'body-too-large', message: 'The request is too large.' })
        return
      }
      if (error?.code === 'invalid-json') {
        sendJson(res, 400, { ok: false, error: 'invalid-json', message: 'The request body must be JSON.' })
        return
      }
      const status = httpStatus(error)
      if (status === 500) {
        ctx.logger?.warn?.(`dsh-memory: request failed (${typeof error?.code === 'string' ? error.code : 'error'})`)
        sendJson(res, 500, { ok: false, error: 'storage-error', message: 'Could not access the memory store. Try again.' })
        return
      }
      sendJson(res, status, { ok: false, error: error.code, message: error.message })
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    handler: handle,
  }), 'dsh-memory: entries routes')
}
