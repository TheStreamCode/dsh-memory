import assert from 'node:assert/strict'
import http from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'dsh-memory-host-'))
const previousHome = process.env.DSH_HOME
process.env.DSH_HOME = home
const wsA = join(home, 'project-a')
const wsB = join(home, 'project-b')
const storeFile = join(home, 'storages', 'dsh-memory.json')

const mod = await import('../index.js')
assert.deepEqual(mod.inject, ['tools', 'systemPrompt', 'webServer'])

function makeHarness(config = {}, existing = {}) {
  const state = {
    routes: new Map(),
    tools: new Map(),
    contexts: new Map(),
    warns: [],
    disposed: [],
    server: null,
    base: '',
  }
  if (existing.tool) state.tools.set('memory', existing.tool)
  const ctx = {
    logger: { warn: (message) => state.warns.push(String(message)), info() {} },
    tools: {
      get(name) { return state.tools.get(name) },
      register(definition) {
        if (state.tools.has(definition.name)) throw new Error('duplicate tool')
        state.tools.set(definition.name, definition)
        return () => { if (state.tools.get(definition.name) === definition) state.tools.delete(definition.name) }
      },
    },
    systemPrompt: {
      context(definition) {
        assert.equal(state.contexts.has(definition.name), false)
        state.contexts.set(definition.name, definition)
        return () => state.contexts.delete(definition.name)
      },
    },
    webServer: {
      register(route) {
        assert.equal(state.routes.has(route.path), false)
        state.routes.set(route.path, route)
        return () => state.routes.delete(route.path)
      },
    },
    get(name) {
      if (name === 'workingDirectory') {
        return { get(session) { return session?.effectiveCwd ?? session?.header?.cwd } }
      }
      if (name === 'workspaceRegistry') return existing.workspaceRegistry
      return undefined
    },
    inject(dependencies, callback) {
      if (existing.workspaceRegistry && dependencies.includes('workspaceRegistry')) callback(ctx)
      return () => {}
    },
    effect(fn) {
      const dispose = fn()
      if (typeof dispose === 'function') state.disposed.push(dispose)
      return dispose
    },
  }
  mod.apply(ctx, config)
  return state
}

async function startServer(state) {
  state.server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let route
    for (const candidate of state.routes.values()) {
      if (candidate.kind === 'prefix' && url.pathname.startsWith(candidate.path)) route = candidate
      if (candidate.kind === 'exact' && url.pathname === candidate.path) route = candidate
    }
    if (!route) {
      res.writeHead(404)
      res.end('missing')
      return
    }
    const peer = req.headers['x-test-principal'] === 'guest'
      ? { principal: { kind: 'guest' } }
      : { principal: { kind: 'owner' } }
    Promise.resolve(route.handler(req, res, peer)).catch((error) => {
      if (!res.writableEnded) {
        res.writeHead(500)
        res.end(String(error))
      }
    })
  })
  state.server.listen(0, '127.0.0.1')
  await once(state.server, 'listening')
  state.base = `http://127.0.0.1:${state.server.address().port}/api/dsh-memory`
}

async function stopServer(state) {
  if (state.server !== null) {
    state.server.closeAllConnections?.()
    await new Promise((resolve) => state.server.close(resolve))
    state.server = null
  }
}

function disposeHarness(state) {
  for (const dispose of state.disposed.splice(0)) {
    if (typeof dispose === 'function') dispose()
  }
}

async function apiRequest(base, path = '/entries', { method = 'GET', body, raw, principal } = {}) {
  const init = { method, headers: { accept: 'application/json' } }
  if (principal !== undefined) init.headers['x-test-principal'] = principal
  if (raw !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = raw
  } else if (body !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  const response = await fetch(`${base}${path}`, init)
  let payload = null
  try {
    payload = await response.json()
  } catch {
    payload = null
  }
  return { status: response.status, headers: response.headers, payload }
}

try {
  const state = makeHarness({ maxEntriesPerScope: 5, maxTextChars: 120, maxInjectedChars: 900, injectMemories: true })
  assert.equal(state.routes.size, 1)
  const route = state.routes.get('/api/dsh-memory')
  assert.equal(route.kind, 'prefix')
  assert.equal(typeof route.handler, 'function')
  assert.equal(state.tools.size, 1)
  assert.equal(state.contexts.size, 1)

  const tool = state.tools.get('memory')
  assert.equal(tool.name, 'memory')
  assert.equal(tool.host, 'independent')
  assert.equal(tool.parameters.required[0], 'action')
  assert.deepEqual(tool.parameters.properties.action.enum, ['search', 'remember', 'update', 'forget'])
  assert.deepEqual(tool.parameters.properties.kind.enum, ['preference', 'fact', 'decision', 'lesson'])
  assert.match(tool.description, /long-term memory/)
  assert.match(tool.description, /Never save secrets/)
  const rendered = tool.output.render({}, { text: 'hello' })
  assert.deepEqual(rendered, [{ type: 'text', text: 'hello' }])

  const context = state.contexts.get('memory:long-term')
  assert.equal(context.order, 230)
  assert.equal(context.interpolate, false)
  assert.equal(context.required, true)
  assert.equal(typeof context.text, 'function')
  assert.equal(context.text({ session: { header: { cwd: wsA } } }), '')
  assert.equal(context.text({}), '')
  assert.equal(context.text(undefined), '')

  await startServer(state)
  let response = await apiRequest(state.base, '/entries', { principal: 'guest' })
  assert.equal(response.status, 403)
  assert.equal(response.payload.error, 'owner-only')
  assert.equal('entries' in response.payload, false, 'a non-owner gets no note data')
  response = await apiRequest(state.base, '/entries', {
    method: 'POST', principal: 'guest', body: { text: 'Guest note', scope: 'global' },
  })
  assert.equal(response.status, 403)

  response = await apiRequest(state.base)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^application\/json; charset=utf-8/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.deepEqual(response.payload, { ok: true, entries: [], limits: { maxEntriesPerScope: 5, maxTextChars: 120 } })

  const signal = new AbortController().signal
  const exec = (cwd, id = 'session-aaa', effectiveCwd = cwd) => ({
    agent: { id, session: { header: { cwd }, effectiveCwd } },
    signal,
  })
  const call = (args, cwd = wsA, id = 'session-aaa') => tool.execute(args, exec(cwd, id))
  const text = async (args, cwd = wsA, id = 'session-aaa') => (await call(args, cwd, id)).text

  // ---- remember / search / injection through the real tool ----
  let out = await text({ action: 'remember', text: 'Prefer Italian replies.', kind: 'preference', scope: 'global' })
  const globalId = out.match(/\[(m-[0-9a-f]{8})\]/)[1]
  assert.match(out, /^Saved memory \[m-[0-9a-f]{8}\] \(preference, global\): Prefer Italian replies\.$/)
  out = await text({ action: 'remember', text: 'Keep the built-in HTTP fetch provider.', kind: 'decision' })
  const noteA = out.match(/\[(m-[0-9a-f]{8})\]/)[1]
  assert.match(out, /^Saved memory \[m-[^)]+\] \(decision, workspace project-a\):/)
  out = await text({ action: 'remember', text: 'Use tabs for indentation.', kind: 'preference', scope: 'workspace' }, wsB)
  const noteB = out.match(/\[(m-[0-9a-f]{8})\]/)[1]
  assert.match(out, /\(preference, workspace project-b\)/)
  out = await text({ action: 'remember', text: 'prefer italian replies.', scope: 'global' })
  assert.match(out, /^Already saved as \[m-[^\]]+\] \(preference, global\):/)
  assert.equal(out.includes('Saved memory'), false)

  const injectedA = context.text({ session: { header: { cwd: wsA } } })
  assert.match(injectedA, /^## Long-term memory/)
  assert.equal(injectedA.includes('Prefer Italian replies.'), true)
  assert.equal(injectedA.includes('Keep the built-in HTTP fetch provider.'), true)
  assert.equal(injectedA.includes('Use tabs for indentation.'), false, 'wsB note is not injected in wsA')
  assert.equal(injectedA.includes(`Workspace notes (${wsA})`), true)
  assert.ok(injectedA.length <= 900)
  const injectedB = context.text({ session: { header: { cwd: wsB } } })
  assert.equal(injectedB.includes('Use tabs for indentation.'), true)
  assert.equal(injectedB.includes('Keep the built-in HTTP fetch provider.'), false, 'wsA note is not injected in wsB')
  const injectedGlobalOnly = context.text({})
  assert.equal(injectedGlobalOnly.includes('Workspace notes'), false)
  assert.equal(injectedGlobalOnly.includes('Prefer Italian replies.'), true)

  // a Host move of the Session changes the effective workspace even when the original header stays
  const movedSession = { header: { cwd: wsA }, effectiveCwd: wsB }
  const movedInjection = context.text({ session: movedSession })
  assert.equal(movedInjection.includes('Use tabs for indentation.'), true, 'the new workspace notes are recalled')
  assert.equal(movedInjection.includes('Keep the built-in HTTP fetch provider.'), false, 'the old workspace is not recalled')
  const movedExec = { agent: { id: 'session-moved', session: movedSession }, signal }
  const movedFetch = await tool.execute({ action: 'search', query: 'fetch' }, movedExec)
  assert.match(movedFetch.text, /^No memories matched "fetch"/)
  const movedTabs = await tool.execute({ action: 'search', query: 'tabs' }, movedExec)
  assert.equal(movedTabs.text.includes('Use tabs for indentation.'), true)

  out = await text({ action: 'search', query: 'tabs' })
  assert.equal(out, 'No memories matched "tabs". Try fewer or different words; search checks keywords, not meaning.')
  out = await text({ action: 'search', query: 'fetch' })
  assert.match(out, /^Memory search for "fetch"\. Memories \(1\):/)
  assert.equal(out.includes(noteA), true)
  out = await text({ action: 'search', query: 'tabs' }, wsB)
  assert.equal(out.includes('Use tabs for indentation.'), true)
  out = await text({ action: 'search' })
  assert.match(out, /^Memories \(2\):/)
  out = await text({ action: 'search', query: 'fetch', scope: 'global' })
  assert.match(out, /^No memories matched "fetch"/)
  out = await text({ action: 'search', kind: 'decision' })
  assert.equal(out.includes(noteA), true)
  out = await text({ action: 'search', limit: 1 })
  assert.match(out, /^Memories \(showing 1 of 2\):/)
  out = await text({ action: 'search', scope: 'workspace' }, null)
  assert.match(out, /This session has no workspace/)

  // ---- validation and cancellation on the tool path ----
  await assert.rejects(call({ action: 'remember', text: '   ' }), /remember needs non-empty "text"/)
  await assert.rejects(call({ action: 'remember', text: 'x', scope: 'workspace' }, null), /has no workspace/)
  await assert.rejects(call({ action: 'nope' }), /action must be one of/)
  await assert.rejects(call({ action: 'search', limit: 0 }), /limit must be an integer/)
  await assert.rejects(call({ action: 'search', limit: 21 }), /limit must be an integer/)
  await assert.rejects(call({ action: 'search', scope: 'everything' }), /scope for search must be/)
  await assert.rejects(call({ action: 'search', kind: 'wish' }), /kind must be one of/)
  await assert.rejects(call({ action: 'update', id: globalId }), /needs new "text" or "kind"/)
  await assert.rejects(call({ action: 'forget' }), /needs the "id"/)
  const aborted = new AbortController()
  aborted.abort(new Error('caller stopped it'))
  await assert.rejects(tool.execute({ action: 'search' }, { agent: exec(wsA).agent, signal: aborted.signal }), /caller stopped it/)

  // ---- HTTP list and create ----
  response = await apiRequest(state.base)
  assert.equal(response.payload.entries.length, 3)
  assert.equal(response.payload.entries.find((entry) => entry.id === globalId).source.sessionId, 'session-aaa')
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'Use the metric system.', kind: 'preference', scope: 'global' } })
  assert.equal(response.status, 200)
  assert.equal(response.payload.duplicate, false)
  const metricId = response.payload.entry.id
  assert.deepEqual(response.payload.entry.source, { origin: 'ui' })
  assert.equal(response.payload.entry.scope, 'global')
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'Use the metric system.', kind: 'preference', scope: 'global' } })
  assert.equal(response.status, 200)
  assert.equal(response.payload.duplicate, true)
  assert.equal(response.payload.entry.id, metricId)
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'Test coverage lives under test/.', kind: 'fact', scope: 'workspace', workspace: wsA } })
  assert.equal(response.status, 200)
  const coverageId = response.payload.entry.id
  assert.equal(response.payload.entry.workspace, wsA)
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'Run tests before committing.', kind: 'decision', scope: 'workspace', workspace: wsA } })
  assert.equal(response.status, 200)
  const testsId = response.payload.entry.id
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'A default-scope note.' } })
  assert.equal(response.status, 200)
  assert.equal(response.payload.entry.scope, 'global')
  const defaultId = response.payload.entry.id

  // list rows are copies ordered by update time and carry every field the page needs
  response = await apiRequest(state.base)
  assert.ok(response.payload.entries.some((entry) => entry.id === defaultId))
  for (const entry of response.payload.entries) {
    for (const key of ['id', 'text', 'kind', 'scope', 'workspace', 'workspaces', 'createdAt', 'updatedAt', 'source']) assert.ok(key in entry, key)
  }

  // ---- HTTP errors and methods ----
  assert.equal((await apiRequest(state.base, '/nope')).status, 404)
  response = await apiRequest(state.base, '/entries', { method: 'PUT' })
  assert.equal(response.status, 405)
  assert.match(response.headers.get('allow'), /GET, POST/)
  response = await apiRequest(state.base, '/entries', { method: 'POST', raw: '{' })
  assert.equal(response.status, 400)
  assert.equal(response.payload.error, 'invalid-json')
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: '   ', scope: 'global' } })
  assert.equal(response.status, 400)
  assert.equal(response.payload.error, 'invalid')
  assert.match(response.payload.message, /Memory text is empty/)
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'x', kind: 'wish' } })
  assert.equal(response.status, 400)
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'x', scope: 'all' } })
  assert.equal(response.status, 400)
  assert.equal(response.payload.error, 'invalid-scope')
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'x', scope: 'workspace' } })
  assert.equal(response.status, 400)
  assert.match(response.payload.message, /workspace id or path is required/)
  response = await apiRequest(state.base, '/entries', { method: 'POST', body: { text: 'x', scope: 'workspace', workspace: 5 } })
  assert.equal(response.status, 400)
  assert.equal(response.payload.error, 'invalid-workspace')
  response = await apiRequest(state.base, '/entries', { method: 'POST', raw: JSON.stringify({ text: 'x'.repeat(130), scope: 'global' }) })
  assert.equal(response.status, 400)
  assert.match(response.payload.message, /Memory text is too long/)

  // ---- HTTP patch and delete ----
  response = await apiRequest(state.base, `/entries/${metricId}`, { method: 'PATCH', body: { text: 'Use the metric system and Celsius.', kind: 'preference' } })
  assert.equal(response.status, 200)
  assert.equal(response.payload.entry.text, 'Use the metric system and Celsius.')
  response = await apiRequest(state.base, `/entries/${metricId}`, { method: 'PATCH', body: { text: 'Prefer Italian replies.' } })
  assert.equal(response.status, 409)
  assert.equal(response.payload.error, 'conflict')
  response = await apiRequest(state.base, '/entries/m-notfound', { method: 'PATCH', body: { text: 'x' } })
  assert.equal(response.status, 404)
  assert.equal(response.payload.error, 'not-found')
  response = await apiRequest(state.base, '/entries/m-1', { method: 'PATCH', body: { text: 'x' } })
  assert.equal(response.status, 404)
  assert.equal(response.payload.error, 'not-found', 'a short id prefix is a missing note, not an invalid request')
  response = await apiRequest(state.base, '/entries/zzz', { method: 'DELETE' })
  assert.equal(response.status, 404)
  assert.equal(response.payload.error, 'not-found')
  response = await apiRequest(state.base, `/entries/${metricId}`, { method: 'PATCH', body: {} })
  assert.equal(response.status, 400)
  response = await apiRequest(state.base, `/entries/${metricId}`, { method: 'PUT' })
  assert.equal(response.status, 405)
  assert.match(response.headers.get('allow'), /PATCH, DELETE/)
  response = await apiRequest(state.base, `/entries/${coverageId}`, { method: 'DELETE' })
  assert.equal(response.status, 200)
  assert.equal(response.payload.entry.id, coverageId)
  response = await apiRequest(state.base, `/entries/${coverageId}`, { method: 'DELETE' })
  assert.equal(response.status, 404)

  // ---- request bodies are bounded before parsing ----
  response = await apiRequest(state.base, '/entries', {
    method: 'POST', raw: JSON.stringify({ text: 'x'.repeat(17 * 1024), scope: 'global' }),
  })
  assert.equal(response.status, 413)
  assert.equal(response.payload.error, 'body-too-large')
  response = await apiRequest(state.base)
  assert.equal(response.payload.entries.some((entry) => entry.text.startsWith('xxxx')), false)

  // ---- tool update, forget, and scope boundaries after the HTTP mutations ----
  await assert.rejects(call({ action: 'update', id: noteA, text: 'changed' }, wsB), /not found in this workspace/)
  out = await text({ action: 'update', id: noteA.slice(0, 6), text: 'Use the built-in HTTP fetch provider for pages.', kind: 'fact' })
  assert.match(out, new RegExp(`^Updated \\[${noteA}\\] \\(fact, workspace project-a\\):`))
  assert.match(context.text({ session: { header: { cwd: wsA } } }), /for pages\./)
  await assert.rejects(call({ action: 'update', id: noteA, text: 'Run tests before committing.' }), /already exists as memory/)
  out = await text({ action: 'update', id: globalId, text: 'Prefer Italian replies.' }, wsB)
  assert.match(out, /^Updated \[/)
  out = await text({ action: 'search', query: 'metric' })
  assert.equal(out.includes('Celsius'), true)
  await assert.rejects(call({ action: 'forget', id: noteB }, wsA), /not found in this workspace/)
  out = await text({ action: 'forget', id: noteB }, wsB)
  assert.match(out, /^Forgot \[m-[^\]]+\] \(preference, workspace project-b\): Use tabs for indentation\.$/)
  out = await text({ action: 'search', query: 'tabs' }, wsB)
  assert.match(out, /^No memories matched/)
  out = await text({ action: 'remember', text: 'No project context needed.', kind: 'fact' }, null, 'session-bbb')
  assert.match(out, /\(fact, global\): No project context needed\.$/)

  // ---- a restart reloads from disk and a disabled injector adds no section ----
  response = await apiRequest(state.base)
  const countBefore = response.payload.entries.length
  const idsBefore = response.payload.entries.map((entry) => entry.id).sort()
  disposeHarness(state)
  assert.equal(state.tools.size, 0)
  assert.equal(state.contexts.size, 0)
  assert.equal(state.routes.size, 0)
  await stopServer(state)
  assert.equal(existsSync(storeFile), true)
  const onDisk = JSON.parse(readFileSync(storeFile, 'utf8'))
  assert.equal(onDisk.version, 2)
  assert.equal(onDisk.entries.length, countBefore)

  const reloaded = makeHarness({ maxEntriesPerScope: 5, maxTextChars: 120, maxInjectedChars: 900, injectMemories: true })
  assert.equal(reloaded.tools.get('memory') !== undefined, true)
  assert.equal(reloaded.contexts.get('memory:long-term').text({ session: { header: { cwd: wsA } } }).includes('for pages.'), true)
  const reloadedSearch = await reloaded.tools.get('memory').execute({ action: 'search', query: 'metric' }, exec(wsA))
  assert.equal(reloadedSearch.text.includes('Celsius'), true)
  await startServer(reloaded)
  const listAfter = (await apiRequest(reloaded.base)).payload.entries
  assert.equal(listAfter.length, countBefore)
  assert.deepEqual(listAfter.map((entry) => entry.id).sort(), idsBefore)
  await stopServer(reloaded)
  disposeHarness(reloaded)

  const noInject = makeHarness({ injectMemories: false })
  assert.equal(noInject.contexts.size, 0, 'injectMemories:false registers no prompt context')
  assert.equal(noInject.tools.has('memory'), true)
  disposeHarness(noInject)

  const preset = { name: 'memory', description: 'pre-existing tool' }
  const collision = makeHarness({}, { tool: preset })
  assert.equal(collision.tools.get('memory'), preset, 'an existing memory tool is not overwritten')
  assert.equal(collision.warns.some((line) => line.includes('already registered')), true)
  assert.equal(collision.contexts.size, 1)
  disposeHarness(collision)

  // Out-of-range settings fall back to the documented defaults.
  const clamped = makeHarness({ maxEntriesPerScope: 0, maxTextChars: 10, maxInjectedChars: 50000 })
  await startServer(clamped)
  const clampedList = await apiRequest(clamped.base)
  assert.deepEqual(clampedList.payload.limits, { maxEntriesPerScope: 30, maxTextChars: 400 })
  await stopServer(clamped)
  disposeHarness(clamped)

  // ---- HTTP scope moves, validation and persistence ----
  process.env.DSH_HOME = join(home, 'move-home')
  let movedGlobalId
  let movedWorkspaceId
  let retargetedId
  const movedRetargetPath = join(home, 'move-home', 'unregistered-project')
  const moving = makeHarness({ maxEntriesPerScope: 10, maxTextChars: 120, injectMemories: false })
  await startServer(moving)
  try {
    const createNote = async (body) => {
      const created = await apiRequest(moving.base, '/entries', { method: 'POST', body })
      assert.equal(created.status, 200)
      return created.payload.entry
    }
    const movingGlobal = await createNote({ text: 'Move me to a workspace.', kind: 'fact', scope: 'global' })
    movedGlobalId = movingGlobal.id
    const movingWorkspace = await createNote({ text: 'Move me to global.', kind: 'decision', scope: 'workspace', workspace: wsA })
    movedWorkspaceId = movingWorkspace.id
    const movingRetarget = await createNote({ text: 'Move me to another workspace.', kind: 'lesson', scope: 'workspace', workspace: wsA })
    retargetedId = movingRetarget.id

    // invalid scope, workspace type, conflicting fields and missing workspace are rejected
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', body: { scope: 'everything' } })
    assert.equal(response.status, 400)
    assert.equal(response.payload.error, 'invalid-scope')
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', body: { scope: 'workspace', workspace: 7 } })
    assert.equal(response.status, 400)
    assert.equal(response.payload.error, 'invalid-workspace')
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', body: { scope: 'global', workspace: wsB } })
    assert.equal(response.status, 400)
    assert.match(response.payload.message, /cannot have a workspace/)
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', body: { scope: 'workspace' } })
    assert.equal(response.status, 400)
    assert.match(response.payload.message, /workspace id or path is required/)
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', body: { scope: 'workspace', workspace: '   ' } })
    assert.equal(response.status, 400)
    response = await apiRequest(moving.base, `/entries/${movingRetarget.id}`, { method: 'PATCH', body: { workspace: '' } })
    assert.equal(response.status, 400)
    assert.match(response.payload.message, /workspace id or path is required/)
    response = await apiRequest(moving.base, `/entries/${movingRetarget.id}`, { method: 'PATCH', body: { workspace: '   ' } })
    assert.equal(response.status, 400)
    assert.match(response.payload.message, /workspace id or path is required/)
    response = await apiRequest(moving.base, `/entries/${movingRetarget.id}`, { method: 'PATCH', body: { scope: 'global', workspace: '' } })
    assert.equal(response.status, 400)
    assert.match(response.payload.message, /cannot have a workspace/)
    response = await apiRequest(moving.base)
    assert.equal(response.payload.entries.find((entry) => entry.id === movingGlobal.id).scope, 'global')
    assert.equal(response.payload.entries.find((entry) => entry.id === movingRetarget.id).scope, 'workspace', 'empty workspace strings do not clear a workspace note')
    assert.equal(response.payload.entries.find((entry) => entry.id === movingRetarget.id).workspace, wsA)

    // global -> workspace
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', body: { scope: 'workspace', workspace: wsB } })
    assert.equal(response.status, 200)
    assert.equal(response.payload.entry.scope, 'workspace')
    assert.equal(response.payload.entry.workspace, wsB)
    assert.equal(response.payload.entry.text, 'Move me to a workspace.')

    // workspace -> global
    response = await apiRequest(moving.base, `/entries/${movingWorkspace.id}`, { method: 'PATCH', body: { scope: 'global' } })
    assert.equal(response.status, 200)
    assert.equal(response.payload.entry.scope, 'global')
    assert.equal(response.payload.entry.workspace, null)

    // workspace -> workspace using only workspace, then a normalized unregistered path
    response = await apiRequest(moving.base, `/entries/${movingRetarget.id}`, { method: 'PATCH', body: { workspace: wsB } })
    assert.equal(response.status, 200)
    assert.equal(response.payload.entry.scope, 'workspace')
    assert.equal(response.payload.entry.workspace, wsB)
    response = await apiRequest(moving.base, `/entries/${movingRetarget.id}`, { method: 'PATCH', body: { scope: 'workspace', workspace: `  ${movedRetargetPath}  ` } })
    assert.equal(response.status, 200)
    assert.equal(response.payload.entry.workspace, movedRetargetPath)

    // text/kind-only patches keep working without touching scope
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', body: { text: 'Updated workspace text.', kind: 'decision' } })
    assert.equal(response.status, 200)
    assert.equal(response.payload.entry.text, 'Updated workspace text.')
    assert.equal(response.payload.entry.kind, 'decision')
    assert.equal(response.payload.entry.scope, 'workspace')
    assert.equal(response.payload.entry.workspace, wsB)

    // duplicate text in the destination scope returns 409 and leaves both notes unchanged
    const duplicateGlobal = await createNote({ text: 'Cross-scope duplicate.', kind: 'fact', scope: 'global' })
    const duplicateWorkspace = await createNote({ text: 'CROSS-SCOPE DUPLICATE.', kind: 'fact', scope: 'workspace', workspace: wsA })
    response = await apiRequest(moving.base, `/entries/${duplicateGlobal.id}`, { method: 'PATCH', body: { scope: 'workspace', workspace: wsA } })
    assert.equal(response.status, 409)
    assert.equal(response.payload.error, 'conflict')
    response = await apiRequest(moving.base, `/entries/${duplicateWorkspace.id}`, { method: 'PATCH', body: { scope: 'global' } })
    assert.equal(response.status, 409)
    assert.equal(response.payload.error, 'conflict')
    response = await apiRequest(moving.base)
    assert.equal(response.payload.entries.find((entry) => entry.id === duplicateGlobal.id).scope, 'global')
    assert.equal(response.payload.entries.find((entry) => entry.id === duplicateWorkspace.id).scope, 'workspace')

    // a non-owner still cannot move notes
    response = await apiRequest(moving.base, `/entries/${movingGlobal.id}`, { method: 'PATCH', principal: 'guest', body: { scope: 'global' } })
    assert.equal(response.status, 403)
    assert.equal(response.payload.error, 'owner-only')
  } finally {
    await stopServer(moving)
    disposeHarness(moving)
  }

  const movingReloaded = makeHarness({ injectMemories: false })
  await startServer(movingReloaded)
  try {
    response = await apiRequest(movingReloaded.base)
    const reloadedMoved = response.payload.entries.find((entry) => entry.id === movedGlobalId)
    assert.equal(reloadedMoved.scope, 'workspace')
    assert.equal(reloadedMoved.workspace, wsB)
    assert.equal(reloadedMoved.text, 'Updated workspace text.')
    const reloadedPromoted = response.payload.entries.find((entry) => entry.id === movedWorkspaceId)
    assert.equal(reloadedPromoted.scope, 'global')
    assert.equal(reloadedPromoted.workspace, null)
    const reloadedRetargeted = response.payload.entries.find((entry) => entry.id === retargetedId)
    assert.equal(reloadedRetargeted.scope, 'workspace')
    assert.equal(reloadedRetargeted.workspace, movedRetargetPath)
  } finally {
    await stopServer(movingReloaded)
    disposeHarness(movingReloaded)
    process.env.DSH_HOME = home
  }

  // ---- notes targeting several workspaces through the HTTP API and recall ----
  process.env.DSH_HOME = join(home, 'multi-home')
  const multi = makeHarness({ maxEntriesPerScope: 2, maxTextChars: 120, maxInjectedChars: 1500, injectMemories: true })
  await startServer(multi)
  try {
    const wsC = join(home, 'project-c')
    response = await apiRequest(multi.base, '/entries', {
      method: 'POST',
      body: { text: 'Shared decision for two projects.', kind: 'decision', scope: 'workspace', workspaces: [wsB, wsA, wsB] },
    })
    assert.equal(response.status, 200)
    assert.deepEqual(response.payload.entry.workspaces, [wsA, wsB])
    assert.equal(response.payload.entry.workspace, wsA)
    const sharedId = response.payload.entry.id
    response = await apiRequest(multi.base, '/entries', {
      method: 'POST',
      body: { text: 'shared decision for two projects.', kind: 'fact', scope: 'workspace', workspaces: [wsB, wsA] },
    })
    assert.equal(response.status, 200)
    assert.equal(response.payload.duplicate, true)
    assert.equal(response.payload.entry.id, sharedId)

    response = await apiRequest(multi.base, '/entries', {
      method: 'POST', body: { text: 'Bad targets.', scope: 'workspace', workspaces: 'not-a-list' },
    })
    assert.equal(response.status, 400)
    assert.equal(response.payload.error, 'invalid-workspace')
    response = await apiRequest(multi.base, '/entries', {
      method: 'POST', body: { text: 'Conflicting targets.', scope: 'workspace', workspace: wsA, workspaces: [wsA] },
    })
    assert.equal(response.status, 400)
    assert.equal(response.payload.error, 'invalid-workspace')
    response = await apiRequest(multi.base, '/entries', {
      method: 'POST', body: { text: 'Empty targets.', scope: 'workspace', workspaces: [] },
    })
    assert.equal(response.status, 400)
    assert.match(response.payload.message, /workspace id or path is required/)

    const multiContext = multi.contexts.get('memory:long-term')
    assert.equal(multiContext.text({ session: { header: { cwd: wsA } } }).includes('Shared decision for two projects.'), true)
    assert.equal(multiContext.text({ session: { header: { cwd: wsB } } }).includes('Shared decision for two projects.'), true)
    assert.equal(multiContext.text({ session: { header: { cwd: wsC } } }).includes('Shared decision for two projects.'), false)
    const multiTool = multi.tools.get('memory')
    const multiExecA = { agent: { id: 'session-multi-a', session: { header: { cwd: wsA } } }, signal }
    const multiExecB = { agent: { id: 'session-multi-b', session: { header: { cwd: wsB } } }, signal }
    const multiSearch = await multiTool.execute({ action: 'search', query: 'shared' }, multiExecA)
    assert.match(multiSearch.text, /decision, workspaces project-a, project-b: Shared decision for two projects\./)
    const multiUpdate = await multiTool.execute({ action: 'update', id: sharedId, kind: 'lesson' }, multiExecB)
    assert.match(multiUpdate.text, /^Updated \[m-[0-9a-f]{8}\] \(lesson, workspaces project-a, project-b\):/)

    response = await apiRequest(multi.base, `/entries/${sharedId}`, {
      method: 'PATCH', body: { workspaces: [wsC, wsB] },
    })
    assert.equal(response.status, 200)
    assert.deepEqual(response.payload.entry.workspaces, [wsB, wsC])
    assert.equal(response.payload.entry.workspace, wsB)
    assert.equal(multiContext.text({ session: { header: { cwd: wsA } } }).includes('Shared decision for two projects.'), false)
    assert.equal(multiContext.text({ session: { header: { cwd: wsC } } }).includes('Shared decision for two projects.'), true)

    response = await apiRequest(multi.base, `/entries/${sharedId}`, {
      method: 'PATCH', body: { workspace: wsA, workspaces: [wsA] },
    })
    assert.equal(response.status, 400)
    assert.equal(response.payload.error, 'invalid-workspace')
    response = await apiRequest(multi.base, `/entries/${sharedId}`, {
      method: 'PATCH', body: { workspaces: 'not-a-list' },
    })
    assert.equal(response.status, 400)
    assert.equal(response.payload.error, 'invalid-workspace')
    response = await apiRequest(multi.base, `/entries/${sharedId}`, {
      method: 'PATCH', body: { scope: 'global', workspaces: [wsA] },
    })
    assert.equal(response.status, 400)
    assert.match(response.payload.message, /cannot have workspaces/)

    const multiOnDisk = JSON.parse(readFileSync(join(home, 'multi-home', 'storages', 'dsh-memory.json'), 'utf8'))
    const sharedOnDisk = multiOnDisk.entries.find((entry) => entry.id === sharedId)
    assert.deepEqual(sharedOnDisk.workspaces, [wsB, wsC])
    assert.equal(sharedOnDisk.workspace, wsB)
  } finally {
    await stopServer(multi)
    disposeHarness(multi)
    process.env.DSH_HOME = home
  }

  // ---- newest note overwrites the oldest in its scope, and the tool says which ----
  process.env.DSH_HOME = join(home, 'evict-home')
  const eviction = makeHarness({ maxEntriesPerScope: 2, maxTextChars: 120, injectMemories: false })
  const evictionTool = eviction.tools.get('memory')
  const evictionExec = { agent: { id: 'session-evict', session: { header: { cwd: wsA } } }, signal }
  const firstOut = await evictionTool.execute({ action: 'remember', text: 'First memory.', kind: 'fact', scope: 'global' }, evictionExec)
  const secondOut = await evictionTool.execute({ action: 'remember', text: 'Second memory.', kind: 'fact', scope: 'global' }, evictionExec)
  const thirdOut = await evictionTool.execute({ action: 'remember', text: 'Third memory.', kind: 'fact', scope: 'global' }, evictionExec)
  assert.match(firstOut.text, /^Saved memory \[m-[0-9a-f]{8}\] \(fact, global\): First memory\.$/)
  assert.match(secondOut.text, /^Saved memory \[m-[0-9a-f]{8}\] \(fact, global\): Second memory\.$/)
  assert.match(thirdOut.text, /^Saved memory \[m-[0-9a-f]{8}\] \(fact, global\): Third memory\.\nReplaced older memory \[m-[0-9a-f]{8}\] \(fact, global\): (?:First|Second) memory\.$/)
  const evictedOnDisk = JSON.parse(readFileSync(join(home, 'evict-home', 'storages', 'dsh-memory.json'), 'utf8'))
  assert.equal(evictedOnDisk.entries.length, 2)
  assert.equal(evictedOnDisk.entries.some((entry) => entry.text === 'Third memory.'), true)
  disposeHarness(eviction)
  process.env.DSH_HOME = home

  // ---- DSH 0.4 workspace ids, environments, shared folders and migration ----
  {
    const registryHome = join(home, 'registry-home')
    process.env.DSH_HOME = registryHome
    const mainA = join(registryHome, 'alpha')
    const extraA = join(registryHome, 'alpha-extra')
    const mainB = join(registryHome, 'beta')
    const sharedA = mainA
    const unregistered = join(registryHome, 'unregistered')
    const storePath = join(registryHome, 'storages', 'dsh-memory.json')
    const environments = new Map([
      ['env-a', { id: 'env-a', resources: [{ kind: 'dir', path: mainA }, { kind: 'dir', path: extraA }] }],
      ['env-b', { id: 'env-b', resources: [{ kind: 'dir', path: mainB }] }],
      ['env-shared', { id: 'env-shared', resources: [{ kind: 'dir', path: sharedA }] }],
    ])
    const workspaces = [
      { id: 'ws-alpha', title: 'Alpha', defaultEnvironmentId: 'env-a', sessionIds: ['session-alpha'] },
      { id: 'ws-beta', title: 'Beta', defaultEnvironmentId: 'env-b', sessionIds: ['session-beta'] },
      { id: 'ws-shared', title: 'Shared Alpha', defaultEnvironmentId: 'env-shared', sessionIds: ['session-shared'] },
    ]
    const workspaceRegistry = {
      archivedSessionIds: [],
      list: () => workspaces,
      get: (id) => workspaces.find((workspace) => workspace.id === id),
      resolveBySession: (sessionId) => workspaces.find((workspace) => workspace.sessionIds.includes(sessionId)),
      environments: {
        get: (id) => environments.get(id),
        mainDirectory(id) { return environments.get(id).resources[0].path },
      },
    }
    const v1Path = join(registryHome, 'seed-v1.json')
    const { mkdirSync } = await import('node:fs')
    mkdirSync(join(registryHome, 'storages'), { recursive: true })
    const { writeFileSync } = await import('node:fs')
    writeFileSync(v1Path, JSON.stringify({
      version: 1,
      entries: [
        { id: 'm-20000001', text: 'AlphaUnique migrated note.', kind: 'fact', scope: 'workspace', workspace: extraA, workspaces: [extraA], createdAt: 1, updatedAt: 10, source: {} },
        { id: 'm-20000002', text: 'BetaUnique migrated note.', kind: 'fact', scope: 'workspace', workspace: mainB, workspaces: [mainB], createdAt: 2, updatedAt: 20, source: {} },
        { id: 'm-20000003', text: 'Ambiguous shared folder note.', kind: 'fact', scope: 'workspace', workspace: sharedA, workspaces: [sharedA], createdAt: 3, updatedAt: 30, source: {} },
        { id: 'm-20000004', text: 'Unregistered legacy note.', kind: 'fact', scope: 'workspace', workspace: unregistered, workspaces: [unregistered], createdAt: 4, updatedAt: 40, source: {} },
        { id: 'm-20000005', text: 'Global registry note.', kind: 'fact', scope: 'global', createdAt: 5, updatedAt: 50, source: {} },
      ],
    }), 'utf8')
    writeFileSync(storePath, readFileSync(v1Path))
    const state = makeHarness(
      { maxEntriesPerScope: 10, maxTextChars: 120, maxInjectedChars: 1500, injectMemories: true },
      { workspaceRegistry },
    )
    try {
      await startServer(state)
      let response = await apiRequest(state.base, '/entries')
      assert.equal(response.status, 200)
      const byId = new Map(response.payload.entries.map((entry) => [entry.id, entry]))
      assert.deepEqual(byId.get('m-20000001').workspaceIds, ['ws-alpha'])
      assert.deepEqual(byId.get('m-20000002').workspaceIds, ['ws-beta'])
      assert.deepEqual(byId.get('m-20000003').workspaceIds, [])
      assert.deepEqual(byId.get('m-20000003').workspaces, [sharedA], 'an ambiguous shared directory stays readable as a legacy path note')
      assert.deepEqual(byId.get('m-20000004').workspaces, [unregistered])
      const migratedDisk = JSON.parse(readFileSync(storePath, 'utf8'))
      assert.equal(migratedDisk.version, 2)

      // Membership wins over the current directory: moving Alpha's session to Beta's directory keeps Alpha notes.
      const context = state.contexts.get('memory:long-term')
      const movedSession = { id: 'session-alpha', header: { cwd: mainA }, effectiveCwd: mainB }
      const movedInjection = context.text({ session: movedSession })
      assert.match(movedInjection, /Workspace notes \(Alpha\)/)
      assert.match(movedInjection, /AlphaUnique migrated note\./)
      assert.equal(movedInjection.includes('BetaUnique migrated note.'), false)
      assert.match(movedInjection, /Ambiguous shared folder note\./, 'legacy notes remain readable through the current directory fallback')

      // Multi-folder environment: a session in the secondary folder still resolves its workspace id.
      const extraSession = { id: 'session-alpha', header: { cwd: extraA } }
      const extraTool = state.tools.get('memory')
      const extraRemember = await extraTool.execute(
        { action: 'remember', text: 'Remembered from secondary folder.', kind: 'fact' },
        { agent: { id: 'session-alpha', session: extraSession }, signal },
      )
      assert.match(extraRemember.text, /\(fact, workspace Alpha\):/)
      response = await apiRequest(state.base, '/entries')
      const extraEntry = response.payload.entries.find((entry) => entry.text === 'Remembered from secondary folder.')
      assert.deepEqual(extraEntry.workspaceIds, ['ws-alpha'])

      // Two workspaces sharing a folder stay distinct by workspace id.
      response = await apiRequest(state.base, '/entries', {
        method: 'POST',
        body: { text: 'Only for Shared Alpha.', kind: 'decision', scope: 'workspace', workspaceIds: ['ws-shared'] },
      })
      assert.equal(response.status, 200)
      assert.deepEqual(response.payload.entry.workspaceIds, ['ws-shared'])
      const sharedSession = { id: 'session-shared', header: { cwd: sharedA } }
      const alphaSession = { id: 'session-alpha', header: { cwd: mainA } }
      assert.match(context.text({ session: sharedSession }), /Only for Shared Alpha\./)
      assert.equal(context.text({ session: alphaSession }).includes('Only for Shared Alpha.'), false)
      const betaSearch = await extraTool.execute(
        { action: 'search', query: 'BetaUnique', scope: 'workspace' },
        { agent: { id: 'session-beta', session: { id: 'session-beta', header: { cwd: mainB } } }, signal },
      )
      assert.match(betaSearch.text, /BetaUnique migrated note\./)

      // API validation for canonical ids.
      response = await apiRequest(state.base, '/entries', {
        method: 'POST', body: { text: 'Bad ids.', scope: 'workspace', workspaceIds: [7] },
      })
      assert.equal(response.status, 400)
      assert.equal(response.payload.error, 'invalid-workspace')
      response = await apiRequest(state.base, '/entries', {
        method: 'POST', body: { text: 'Mixed ids.', scope: 'workspace', workspaceIds: ['ws-alpha'], workspace: mainA },
      })
      assert.equal(response.status, 400)
      assert.equal(response.payload.error, 'invalid-workspace')
    } finally {
      await stopServer(state)
      disposeHarness(state)
      process.env.DSH_HOME = home
    }
  }

  console.log('memory host tests: all assertions passed')
} finally {
  if (previousHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = previousHome
  rmSync(home, { recursive: true, force: true })
}
