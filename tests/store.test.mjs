import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'

const storeMod = await import('../lib/store.js')
assert.equal(storeMod.DEFAULT_MAX_ENTRIES, 30)

const dir = mkdtempSync(join(tmpdir(), 'dsh-memory-test-'))
const file = join(dir, 'nested', 'memory.json')
const wsA = join(dir, 'project-a')
const wsB = join(dir, 'project-b')
let clock = 1_700_000_000_000
const now = () => clock++

try {
  const store = storeMod.createMemoryStore({ file, maxEntriesPerScope: 4, maxTextChars: 80, now })
  assert.deepEqual(store.list(), [])
  assert.deepEqual(store.counts(), { total: 0, global: 0, workspace: 0 })

  // ---- remember, normalize, duplicate, source ----
  const first = await store.remember({ text: '  Prefer   Italian\nreplies. ', kind: 'preference', scope: 'global', source: { sessionId: 'abcdef1234567890' } })
  assert.equal(first.duplicate, false)
  assert.match(first.entry.id, /^m-[0-9a-f]{8}$/)
  assert.equal(first.entry.text, 'Prefer Italian replies.')
  assert.equal(first.entry.kind, 'preference')
  assert.equal(first.entry.scope, 'global')
  assert.equal(first.entry.workspace, null)
  assert.equal(first.entry.source.sessionId, 'abcdef1234567890')
  assert.equal(first.entry.updatedAt, first.entry.createdAt)

  const duplicate = await store.remember({ text: 'prefer italian replies.', kind: 'fact', scope: 'global' })
  assert.equal(duplicate.duplicate, true)
  assert.equal(duplicate.entry.id, first.entry.id)
  assert.equal(store.counts().global, 1)

  const lunch = await store.remember({ text: 'Prefer caffè corretto after lunch.', kind: 'fact', scope: 'global' })
  const wsNote = await store.remember({ text: 'Keep the built-in HTTP fetch provider.', kind: 'decision', scope: 'workspace', workspace: wsA, source: { sessionId: 'abcdef1234567890' } })
  const wsOther = await store.remember({ text: 'Use tabs for indentation.', kind: 'preference', scope: 'workspace', workspace: wsB })
  assert.equal(wsNote.entry.workspace, wsA)
  assert.equal(wsOther.entry.workspace, wsB)
  assert.equal(store.counts().workspace, 2)

  // the same text in another scope is a different note
  const sameGlobal = await store.remember({ text: 'Use tabs for indentation.', kind: 'preference', scope: 'global' })
  assert.equal(sameGlobal.duplicate, false)
  assert.notEqual(sameGlobal.entry.id, wsOther.entry.id)

  // validation runs before anything is written
  await assert.rejects(store.remember({ text: '', scope: 'global' }), /Memory text is empty/)
  await assert.rejects(store.remember({ text: '   ', scope: 'global' }), /Memory text is empty/)
  await assert.rejects(store.remember({ text: 'x', scope: 'global', kind: 'wish' }), /kind must be one of/)
  await assert.rejects(store.remember({ text: 'x'.repeat(81), scope: 'global' }), /Memory text is too long/)
  await assert.rejects(store.remember({ text: 'x', scope: 'workspace' }), /workspace id or path is required/)
  await assert.rejects(store.remember({ text: 'x', scope: 'everything' }), /scope must be/)
  assert.equal(store.counts().global, 3)

  // ---- search is keyword-based and scope-safe ----
  let result = store.search({ query: 'italian', cwd: wsA, limit: 5 })
  assert.equal(result.total, 1)
  assert.equal(result.items[0].id, first.entry.id)
  assert.equal(store.search({ query: 'caffe', cwd: wsA }).items[0].id, lunch.entry.id, 'accents are folded')
  assert.equal(store.search({ query: 'fetch', cwd: wsA }).items[0].id, wsNote.entry.id)
  assert.equal(store.search({ query: 'tabs', cwd: wsA }).total, 1, 'only the global copy is visible from wsA')
  assert.equal(store.search({ query: 'tabs', cwd: wsA }).items[0].scope, 'global')
  assert.equal(store.search({ query: 'tabs', cwd: wsB }).items.some((item) => item.id === wsOther.entry.id), true)
  assert.equal(store.search({ query: 'fetch', cwd: wsB }).total, 0)
  assert.equal(store.search({ query: 'fetch', cwd: null }).total, 0)
  assert.equal(store.search({ query: 'fetch', cwd: wsA, scope: 'global' }).total, 0)
  assert.equal(store.search({ kind: 'decision', cwd: wsA }).items.length, 1)
  assert.equal(store.search({ query: first.entry.id.slice(0, 6), cwd: wsA }).items[0].id, first.entry.id, 'id prefix is searchable')
  assert.equal(store.search({ query: first.entry.id.slice(0, 6), cwd: wsA }).total, 1)
  const limited = store.search({ cwd: wsA, limit: 2 })
  assert.equal(limited.items.length, 2)
  assert.equal(limited.total, 4)
  assert.equal(store.search({ cwd: wsA, scope: 'workspace' }).items[0].id, wsNote.entry.id)
  assert.equal(store.search({ cwd: wsA, scope: 'workspace' }).total, 1)
  assert.throws(() => store.search({ cwd: wsA, limit: 0 }), /limit must be an integer/)
  assert.throws(() => store.search({ cwd: wsA, limit: 21 }), /limit must be an integer/)
  assert.throws(() => store.search({ cwd: wsA, kind: 'other' }), /kind must be one of/)
  // results are copies
  const copy = store.search({ query: 'italian', cwd: wsA }).items[0]
  copy.text = 'mutated'
  assert.equal(store.search({ query: 'italian', cwd: wsA }).items[0].text, 'Prefer Italian replies.')

  // ---- update / forget and their access barrier ----
  const prefix = first.entry.id.slice(0, 6)
  const updated = await store.update(prefix, { text: 'Prefer concise Italian replies.', kind: 'lesson' }, { cwd: wsB })
  assert.equal(updated.id, first.entry.id)
  assert.equal(updated.text, 'Prefer concise Italian replies.')
  assert.equal(updated.kind, 'lesson')
  assert.ok(updated.updatedAt > updated.createdAt)
  assert.equal(updated.source.sessionId, 'abcdef1234567890', 'provenance is preserved')
  await assert.rejects(store.update(first.entry.id, { text: 'Prefer caffè corretto after lunch.' }), /already exists as memory/)
  assert.throws(() => store.update(first.entry.id, {}), /Provide new text or kind/)
  assert.throws(() => store.update(first.entry.id, { kind: 'wish' }), /kind must be one of/)
  await assert.rejects(store.update(wsNote.entry.id, { text: 'changed from the wrong workspace' }, { cwd: wsB }), /not found in this workspace/)
  assert.throws(() => store.update(wsNote.entry.id, { text: '   ' }, { cwd: wsA }), /Memory text is empty/)
  await assert.rejects(store.update('m-deadbeef', { text: 'x' }), /was not found/)
  assert.equal(store.search({ query: 'concise', cwd: wsA }).items[0].kind, 'lesson')
  const kindOnly = await store.update(wsNote.entry.id, { kind: 'fact' }, { cwd: wsA })
  assert.equal(kindOnly.kind, 'fact')

  await assert.rejects(store.forget(wsNote.entry.id, { cwd: wsB }), /not found in this workspace/)
  const removed = await store.forget(wsNote.entry.id, { cwd: wsA })
  assert.equal(removed.id, wsNote.entry.id)
  await assert.rejects(store.forget(wsNote.entry.id, { cwd: wsA }), /was not found/)
  assert.equal(store.search({ cwd: wsA }).total, 3)
  const wsRefill = await store.remember({ text: 'Workspace A still has room.', kind: 'fact', scope: 'workspace', workspace: wsA })
  assert.equal(wsRefill.duplicate, false)

  // ---- injection: global + current workspace only, deterministic, bounded ----
  const injectedA = store.injection(wsA)
  assert.match(injectedA, /^## Long-term memory/)
  // The header must describe prompt selection accurately: a skipped note can be newer than a shown one.
  assert.match(injectedA, /when a scope is full, newer notes replace the oldest/)
  assert.match(injectedA, /prompt budget can leave out recent notes that do not fit, so an omitted note is not necessarily older/)
  assert.match(injectedA, /Global notes/)
  assert.match(injectedA, /Workspace notes \(.*project-a\)/)
  assert.match(injectedA, /Prefer concise Italian replies\./)
  assert.match(injectedA, /Use tabs for indentation\./, 'global copy is included')
  assert.equal(injectedA.includes('project-b'), false, 'other workspace is never injected')
  assert.equal(injectedA, store.injection(wsA), 'unchanged notes produce identical text')
  const injectedB = store.injection(wsB)
  assert.equal(injectedB.includes('project-a'), false)
  assert.equal(injectedB.includes('Use tabs for indentation.'), true)
  const injectedNone = store.injection(null)
  assert.equal(injectedNone.includes('Workspace notes'), false)
  assert.equal(injectedNone.includes('Global notes'), true)
  assert.equal(store.injection(wsA, 100), '')
  for (const cap of [310, 420, 600, 1500]) {
    const bounded = store.injection(wsA, cap)
    assert.ok(bounded.length <= cap, `injection stays within ${cap}`)
  }
  const mid = store.injection(wsA, 600)
  assert.match(mid, /Global notes/)
  assert.match(mid, /Workspace notes/)
  // escaping braces are plain text because the prompt context disables interpolation
  await store.remember({ text: 'Template placeholder {{not_a_variable}} belongs to the user.', kind: 'fact', scope: 'global' })
  assert.equal(store.injection(wsA).includes('{{not_a_variable}}'), true)
  const multiline = await store.remember({ text: 'Line one\n- fake note\n## heading', kind: 'fact', scope: 'global' })
  assert.equal(multiline.entry.text, 'Line one - fake note ## heading', 'saved text cannot add prompt lines')
  for (const line of store.injection(wsA).split('\n').filter((candidate) => candidate.startsWith('- ['))) {
    assert.match(line, /^- \[m-[0-9a-f]{8}\] (preference|fact|decision|lesson): /, 'every prompt note line has the generated prefix')
  }

  // ---- capacity: newer notes overwrite the least recently updated notes in that scope ----
  const globalsBefore = store.list().filter((entry) => entry.scope === 'global').sort((a, b) => a.updatedAt - b.updatedAt)
  const oldestGlobal = globalsBefore[0]
  const replaced = await store.remember({ text: 'One more note than the cap allows.', scope: 'global' })
  assert.equal(replaced.duplicate, false)
  assert.equal(replaced.evicted.length, 1)
  assert.equal(replaced.evicted[0].id, oldestGlobal.id)
  assert.equal(replaced.evicted[0].text, oldestGlobal.text)
  assert.equal(store.counts().global, 4)
  assert.equal(store.list().some((entry) => entry.id === oldestGlobal.id), false)
  const replacementCopy = await store.remember({ text: 'One more note than the cap allows.', scope: 'global' })
  assert.equal(replacementCopy.duplicate, true)
  assert.equal(replacementCopy.entry.id, replaced.entry.id)
  assert.equal(replacementCopy.evicted.length, 0)
  assert.equal(store.counts().global, 4)
  const extraWorkspace = await store.remember({ text: 'Workspace A still has room for another note.', kind: 'fact', scope: 'workspace', workspace: wsA })
  assert.equal(extraWorkspace.duplicate, false)

  // refreshing an old note makes it newer than the next-oldest one
  const evictFile = join(dir, 'evict.json')
  const eviction = storeMod.createMemoryStore({ file: evictFile, maxEntriesPerScope: 2, maxTextChars: 80, now })
  const evictA = await eviction.remember({ text: 'Oldest note A.', scope: 'global' })
  const evictB = await eviction.remember({ text: 'Oldest note B.', scope: 'global' })
  await eviction.update(evictA.entry.id, { text: 'Oldest note A, refreshed.' })
  const evictC = await eviction.remember({ text: 'Fresh note C.', scope: 'global' })
  assert.equal(evictC.evicted.length, 1)
  assert.equal(evictC.evicted[0].id, evictB.entry.id, 'the note that was not refreshed is overwritten first')
  assert.equal(eviction.list().some((entry) => entry.id === evictA.entry.id), true)
  const evictD = await eviction.remember({ text: 'Fresh note D.', scope: 'global' })
  assert.equal(evictD.evicted[0].id, evictA.entry.id)
  assert.equal(eviction.list().length, 2)
  assert.equal(JSON.parse(readFileSync(evictFile, 'utf8')).entries.length, 2)

  // ---- persistence and concurrent writes ----
  const reloaded = storeMod.createMemoryStore({ file, maxEntriesPerScope: 4, maxTextChars: 80 })
  assert.deepEqual(reloaded.list().map((entry) => entry.text), store.list().map((entry) => entry.text))
  const parsed = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(parsed.version, storeMod.FORMAT_VERSION)
  assert.equal(parsed.entries.length, store.counts().total)

  const concurrentFile = join(dir, 'concurrent.json')
  const concurrent = storeMod.createMemoryStore({ file: concurrentFile, maxEntriesPerScope: 20, maxTextChars: 80 })
  const written = await Promise.all([0, 1, 2, 3, 4].map((i) => concurrent.remember({ text: `Concurrent note ${i}`, scope: 'global' })))
  assert.equal(new Set(written.map((item) => item.entry.id)).size, 5)
  assert.equal(concurrent.list().length, 5)
  assert.equal(JSON.parse(readFileSync(concurrentFile, 'utf8')).entries.length, 5)
  const dedupedConcurrent = await Promise.all([0, 1, 2, 3].map(() => concurrent.remember({ text: 'Concurrent note 0', scope: 'global' })))
  assert.equal(dedupedConcurrent.filter((item) => item.duplicate).length, 4)
  assert.equal(new Set(dedupedConcurrent.map((item) => item.entry.id)).size, 1)
  assert.equal(concurrent.list().length, 5)

  // A failed write leaves both the in-memory list and later writes usable.
  const failedFile = join(dir, 'failed-write.json')
  const failedStore = storeMod.createMemoryStore({ file: failedFile, maxTextChars: 80 })
  await failedStore.remember({ text: 'Before the failure.', scope: 'global' })
  rmSync(failedFile)
  mkdirSync(failedFile)
  await assert.rejects(failedStore.remember({ text: 'Never committed.', scope: 'global' }))
  assert.deepEqual(failedStore.list().map((entry) => entry.text), ['Before the failure.'])
  assert.equal(readdirSync(dir).some((name) => name.endsWith('.tmp')), false, 'failed writes clean their temporary file')
  rmSync(failedFile, { recursive: true })
  const recoveredWrite = await failedStore.remember({ text: 'After the failure.', scope: 'global' })
  assert.equal(recoveredWrite.duplicate, false)
  assert.deepEqual(failedStore.list().map((entry) => entry.text).sort(), ['After the failure.', 'Before the failure.'])

  // ---- moving notes between scopes and workspaces ----
  const moveFile = join(dir, 'move-scope.json')
  const moveStore = storeMod.createMemoryStore({ file: moveFile, maxEntriesPerScope: 10, maxTextChars: 160, now })
  const moveGlobal = await moveStore.remember({ text: 'Global scope note to move.', kind: 'fact', scope: 'global' })
  const moveWorkspace = await moveStore.remember({ text: 'Workspace scope note to promote.', kind: 'decision', scope: 'workspace', workspace: wsA })
  const moveMissing = await moveStore.remember({ text: 'Global note needing a workspace error.', kind: 'fact', scope: 'global' })

  // validation runs before changing state
  assert.throws(() => moveStore.update(moveGlobal.entry.id, { scope: 'all' }), /scope must be "global" or "workspace"/)
  assert.throws(() => moveStore.update(moveGlobal.entry.id, { scope: 'workspace', workspace: 42 }), /workspace must be a path string/)
  assert.throws(() => moveStore.update(moveGlobal.entry.id, { scope: 'global', workspace: wsB }), /cannot have a workspace/)
  await assert.rejects(moveStore.update(moveGlobal.entry.id, { scope: 'workspace' }, { allowAll: true }), /workspace id or path is required/)
  await assert.rejects(moveStore.update(moveGlobal.entry.id, { scope: 'workspace', workspace: '   ' }, { allowAll: true }), /workspace id or path is required/)
  assert.equal(moveStore.list().find((entry) => entry.id === moveGlobal.entry.id).scope, 'global', 'failed moves leave the note untouched')

  // only an explicit null workspace clears a workspace note; empty strings fail validation
  await assert.rejects(moveStore.update(moveWorkspace.entry.id, { workspace: '' }, { cwd: wsA }), /workspace id or path is required/)
  await assert.rejects(moveStore.update(moveWorkspace.entry.id, { workspace: '   ' }, { cwd: wsA }), /workspace id or path is required/)
  assert.throws(() => moveStore.update(moveWorkspace.entry.id, { scope: 'global', workspace: '' }, { cwd: wsA }), /cannot have a workspace/)
  assert.throws(() => moveStore.update(moveWorkspace.entry.id, { scope: 'global', workspace: '   ' }, { cwd: wsA }), /cannot have a workspace/)
  assert.equal(moveStore.list().find((entry) => entry.id === moveWorkspace.entry.id).scope, 'workspace', 'an empty workspace string does not promote the note')
  assert.equal(moveStore.list().find((entry) => entry.id === moveWorkspace.entry.id).workspace, wsA)

  // global -> workspace
  const movedToWorkspace = await moveStore.update(moveGlobal.entry.id, { scope: 'workspace', workspace: wsB }, { allowAll: true })
  assert.equal(movedToWorkspace.id, moveGlobal.entry.id)
  assert.equal(movedToWorkspace.scope, 'workspace')
  assert.equal(movedToWorkspace.workspace, wsB)
  assert.equal(movedToWorkspace.text, moveGlobal.entry.text)
  assert.equal(movedToWorkspace.kind, 'fact')
  assert.equal(movedToWorkspace.createdAt, moveGlobal.entry.createdAt)
  assert.ok(movedToWorkspace.updatedAt > moveGlobal.entry.updatedAt)
  assert.equal(moveStore.counts().global, 1)
  assert.equal(moveStore.counts().workspace, 2)
  assert.equal(moveStore.injection(wsB).includes('Global scope note to move.'), true)
  assert.equal(moveStore.injection(wsA).includes('Global scope note to move.'), false)
  assert.equal(moveStore.injection(null).includes('Global scope note to move.'), false)
  assert.equal(moveStore.search({ cwd: wsB, scope: 'workspace' }).items.some((entry) => entry.id === moveGlobal.entry.id), true)

  // workspace -> global
  const promoted = await moveStore.update(moveWorkspace.entry.id, { scope: 'global' }, { cwd: wsA })
  assert.equal(promoted.scope, 'global')
  assert.equal(promoted.workspace, null)
  assert.equal(moveStore.injection(null).includes('Workspace scope note to promote.'), true)
  assert.equal(moveStore.search({ cwd: wsB, scope: 'global' }).items.some((entry) => entry.id === moveWorkspace.entry.id), true)

  // workspace -> workspace, plus the workspace-only convenience and an unregistered valid path
  const retargeted = await moveStore.update(movedToWorkspace.id, { workspace: wsA }, { allowAll: true })
  assert.equal(retargeted.scope, 'workspace')
  assert.equal(retargeted.workspace, wsA)
  assert.equal(moveStore.injection(wsA).includes('Global scope note to move.'), true)
  assert.equal(moveStore.injection(wsB).includes('Global scope note to move.'), false)
  const backToGlobal = await moveStore.update(moveWorkspace.entry.id, { workspace: null }, { allowAll: true })
  assert.equal(backToGlobal.scope, 'global')
  assert.equal(backToGlobal.workspace, null)
  const unregistered = join(dir, 'not-registered', 'project-c')
  const normalized = await moveStore.update(moveMissing.entry.id, {
    scope: 'workspace',
    workspace: `  ${join(dir, 'not-registered', 'project-c', '..', 'project-c')}  `,
  }, { allowAll: true })
  assert.equal(normalized.scope, 'workspace')
  assert.equal(normalized.workspace, unregistered, 'unregistered workspace paths are normalized and accepted')

  // duplicate text in the destination scope is rejected and leaves the note in place
  const dupGlobal = await moveStore.remember({ text: 'Duplicate text across scopes.', kind: 'fact', scope: 'global' })
  const dupWorkspace = await moveStore.remember({ text: 'DUPLICATE TEXT ACROSS SCOPES.', kind: 'fact', scope: 'workspace', workspace: wsB })
  await assert.rejects(moveStore.update(dupGlobal.entry.id, { scope: 'workspace', workspace: wsB }, { allowAll: true }), /already exists as memory/)
  assert.equal(moveStore.list().find((entry) => entry.id === dupGlobal.entry.id).scope, 'global', 'conflicting move does not change the note')
  await assert.rejects(moveStore.update(dupWorkspace.entry.id, { scope: 'global' }, { allowAll: true }), /already exists as memory/)
  assert.equal(moveStore.list().find((entry) => entry.id === dupWorkspace.entry.id).scope, 'workspace')
  const dupA = await moveStore.remember({ text: 'Workspace target duplicate.', kind: 'fact', scope: 'workspace', workspace: wsA })
  const dupB = await moveStore.remember({ text: 'workspace target duplicate.', kind: 'fact', scope: 'workspace', workspace: wsB })
  await assert.rejects(moveStore.update(dupA.entry.id, { scope: 'workspace', workspace: wsB }, { allowAll: true }), /already exists as memory/)
  assert.equal(moveStore.list().find((entry) => entry.id === dupA.entry.id).workspace, wsA)

  // without allowAll, the destination must also be Global or the current workspace
  const limitedGlobal = await moveStore.remember({ text: 'Limited global note to move.', kind: 'fact', scope: 'global' })
  await assert.rejects(moveStore.update(limitedGlobal.entry.id, { scope: 'workspace', workspace: wsB }, { cwd: wsA }),
    (error) => error.code === 'invalid' && /only move to Global or to the current workspace/.test(error.message))
  assert.equal(moveStore.list().find((entry) => entry.id === limitedGlobal.entry.id).scope, 'global', 'a forbidden move leaves the note untouched')
  const limitedWorkspace = await moveStore.remember({ text: 'Limited workspace note to move.', kind: 'fact', scope: 'workspace', workspace: wsA })
  await assert.rejects(moveStore.update(limitedWorkspace.entry.id, { workspace: wsB }, { cwd: wsA }), /only move to Global or to the current workspace/)
  await assert.rejects(moveStore.update(limitedWorkspace.entry.id, { scope: 'workspace', workspace: wsB }, { cwd: wsA }), /only move to Global or to the current workspace/)
  assert.equal(moveStore.list().find((entry) => entry.id === limitedWorkspace.entry.id).workspace, wsA)
  await assert.rejects(moveStore.update(limitedGlobal.entry.id, { scope: 'workspace', workspace: wsA }), /only move to Global or to the current workspace/, 'a move to a workspace requires the caller cwd')
  const movedToCurrent = await moveStore.update(limitedGlobal.entry.id, { scope: 'workspace', workspace: wsA }, { cwd: wsA })
  assert.equal(movedToCurrent.scope, 'workspace')
  assert.equal(movedToCurrent.workspace, wsA)

  const cleared = await moveStore.update(limitedWorkspace.entry.id, { workspace: null }, { cwd: wsA })
  assert.equal(cleared.scope, 'global')
  assert.equal(cleared.workspace, null, 'an explicit null workspace clears a workspace note')
  await assert.rejects(moveStore.update(moveWorkspace.entry.id, { scope: 'workspace', workspace: null }, { allowAll: true }), /workspace id or path is required/)

  // access is checked against the note's current workspace before moving it
  const guarded = await moveStore.remember({ text: 'Guarded workspace note.', kind: 'fact', scope: 'workspace', workspace: wsA })
  await assert.rejects(moveStore.update(guarded.entry.id, { scope: 'global' }, { cwd: wsB }), /not found in this workspace/)
  assert.equal(moveStore.list().find((entry) => entry.id === guarded.entry.id).scope, 'workspace')

  // a move cannot push the destination scope past maxEntriesPerScope
  const fullFile = join(dir, 'full-scope-move.json')
  const fullStore = storeMod.createMemoryStore({ file: fullFile, maxEntriesPerScope: 1, maxTextChars: 160, now })
  const fullGlobal = await fullStore.remember({ text: 'Only global note.', kind: 'fact', scope: 'global' })
  const fullWorkspace = await fullStore.remember({ text: 'Only workspace note.', kind: 'fact', scope: 'workspace', workspace: wsA })
  await assert.rejects(fullStore.update(fullGlobal.entry.id, { scope: 'workspace', workspace: wsA }, { allowAll: true }), (error) => error.code === 'limit' && /destination scope is full/.test(error.message))
  await assert.rejects(fullStore.update(fullWorkspace.entry.id, { scope: 'global' }, { allowAll: true }), (error) => error.code === 'limit')
  assert.equal(fullStore.list().find((entry) => entry.id === fullGlobal.entry.id).scope, 'global')
  assert.equal(fullStore.list().find((entry) => entry.id === fullWorkspace.entry.id).scope, 'workspace')

  // scope moves persist to disk with the new grouping fields
  const reloadedMove = storeMod.createMemoryStore({ file: moveFile, maxEntriesPerScope: 10, maxTextChars: 160 })
  const persistedMove = reloadedMove.list()
  assert.equal(persistedMove.find((entry) => entry.id === retargeted.id).scope, 'workspace')
  assert.equal(persistedMove.find((entry) => entry.id === retargeted.id).workspace, wsA)
  assert.equal(persistedMove.find((entry) => entry.id === promoted.id).scope, 'global')
  assert.equal(persistedMove.find((entry) => entry.id === promoted.id).workspace, null)
  assert.equal(persistedMove.find((entry) => entry.id === normalized.id).workspace, unregistered)
  assert.equal(persistedMove.find((entry) => entry.id === dupGlobal.entry.id).scope, 'global')
  assert.equal(reloadedMove.injection(wsA).includes('Global scope note to move.'), true)
  assert.equal(reloadedMove.injection(null).includes('Workspace scope note to promote.'), true)

  // ---- multi-workspace notes ----
  const wsC = join(dir, 'project-c')
  const multiFile = join(dir, 'multi-workspace.json')
  const multiStore = storeMod.createMemoryStore({ file: multiFile, maxEntriesPerScope: 2, maxTextChars: 120, now })
  const shared = await multiStore.remember({
    text: 'Share the lint configuration.',
    kind: 'decision',
    scope: 'workspace',
    workspaces: [`  ${wsB}  `, wsA, wsB],
  })
  assert.deepEqual(shared.entry.workspaces, [wsA, wsB], 'targets are normalized, de-duplicated and sorted')
  assert.equal(shared.entry.workspace, wsA, 'the first target remains available as the legacy workspace field')
  const sharedDuplicate = await multiStore.remember({
    text: 'share the lint configuration.',
    scope: 'workspace',
    workspaces: [wsB, wsA],
  })
  assert.equal(sharedDuplicate.duplicate, true)
  assert.equal(sharedDuplicate.entry.id, shared.entry.id)
  const sameTextOneTarget = await multiStore.remember({
    text: 'Share the lint configuration.',
    scope: 'workspace',
    workspaces: [wsA],
  })
  assert.equal(sameTextOneTarget.duplicate, false, 'a different workspace target set is a different scope')
  const onlyA = await multiStore.remember({ text: 'Only project A.', scope: 'workspace', workspaces: [wsA] })
  assert.equal(onlyA.duplicate, false)

  // every target workspace recalls and can reach the note; other workspaces cannot
  assert.match(multiStore.injection(wsA), /Share the lint configuration\./)
  assert.match(multiStore.injection(wsB), /Share the lint configuration\./)
  assert.equal(multiStore.injection(wsC).includes('Share the lint configuration.'), false)
  assert.equal(multiStore.search({ query: 'lint', cwd: wsA }).items.length, 2)
  assert.equal(multiStore.search({ query: 'lint', cwd: wsB }).items.length, 1)
  const multiCopy = multiStore.search({ query: 'lint', cwd: wsA }).items[0]
  multiCopy.workspaces.push(wsC)
  assert.deepEqual(multiStore.list().find((entry) => entry.id === shared.entry.id).workspaces, [wsA, wsB], 'copies own their target list')
  const sharedUpdated = await multiStore.update(shared.entry.id, { kind: 'lesson' }, { cwd: wsB })
  assert.equal(sharedUpdated.kind, 'lesson')
  await assert.rejects(multiStore.update(shared.entry.id, { text: 'From the wrong workspace.' }, { cwd: wsC }), /not found in this workspace/)
  await assert.rejects(multiStore.forget(shared.entry.id, { cwd: wsC }), /not found in this workspace/)

  // limits are per exact target set; other target sets do not evict each other
  const multiEvictFile = join(dir, 'multi-workspace-evict.json')
  const multiEvict = storeMod.createMemoryStore({ file: multiEvictFile, maxEntriesPerScope: 2, maxTextChars: 120, now })
  const sharedOldest = await multiEvict.remember({ text: 'Shared oldest.', scope: 'workspace', workspaces: [wsA, wsB] })
  const singleBucket = await multiEvict.remember({ text: 'Single target bucket.', scope: 'workspace', workspaces: [wsA] })
  await multiEvict.remember({ text: 'Shared second.', scope: 'workspace', workspaces: [wsB, wsA] })
  const sharedThird = await multiEvict.remember({ text: 'Shared third.', scope: 'workspace', workspaces: [wsA, wsB] })
  assert.equal(sharedThird.evicted.length, 1)
  assert.equal(sharedThird.evicted[0].id, sharedOldest.entry.id)
  assert.equal(multiEvict.list().some((entry) => entry.id === singleBucket.entry.id), true)

  // updating a note can widen or narrow its target set; explicit moves still guard access and capacity
  const multiMoveFile = join(dir, 'multi-workspace-move.json')
  const multiMove = storeMod.createMemoryStore({ file: multiMoveFile, maxEntriesPerScope: 2, maxTextChars: 120, now })
  const narrow = await multiMove.remember({ text: 'Widen this note.', scope: 'workspace', workspace: wsA })
  await assert.rejects(
    multiMove.update(narrow.entry.id, { workspaces: [wsA, wsB] }, { cwd: wsA }),
    /only move to Global or to the current workspace/,
  )
  assert.deepEqual(multiMove.list().find((entry) => entry.id === narrow.entry.id).workspaces, [wsA])
  const widened = await multiMove.update(narrow.entry.id, { workspaces: [wsB, wsA] }, { allowAll: true })
  assert.deepEqual(widened.workspaces, [wsA, wsB])
  assert.equal(widened.workspace, wsA)
  await assert.rejects(multiMove.update(widened.id, { workspaces: [wsB] }, { cwd: wsA }), /only move to Global or to the current workspace/)
  const narrowed = await multiMove.update(widened.id, { workspaces: [wsB] }, { allowAll: true })
  assert.deepEqual(narrowed.workspaces, [wsB])
  assert.equal(narrowed.workspace, wsB)
  const multiGlobal = await multiMove.update(narrowed.id, { scope: 'global' }, { cwd: wsB })
  assert.equal(multiGlobal.scope, 'global')
  assert.equal(multiGlobal.workspace, null)
  assert.deepEqual(multiGlobal.workspaces, [])
  assert.throws(() => multiMove.update(multiGlobal.id, { scope: 'global', workspaces: [wsA, wsB] }, { allowAll: true }), /cannot have workspaces/)
  assert.throws(() => multiMove.update(narrow.entry.id, { workspace: wsA, workspaces: [wsA] }, { allowAll: true }), /not both/)
  assert.throws(() => multiMove.update(narrow.entry.id, { workspaces: 'not-a-list' }, { allowAll: true }), /array of path strings/)
  assert.throws(() => multiMove.update(narrow.entry.id, { workspaces: [wsA, 7] }, { allowAll: true }), /Each workspace must be a path string/)

  const fullMultiFile = join(dir, 'multi-workspace-full.json')
  const fullMulti = storeMod.createMemoryStore({ file: fullMultiFile, maxEntriesPerScope: 1, maxTextChars: 120, now })
  const fullMoveGlobal = await fullMulti.remember({ text: 'Move into a full target set.', scope: 'global' })
  await fullMulti.remember({ text: 'Full shared target set.', scope: 'workspace', workspaces: [wsA, wsB] })
  await assert.rejects(
    fullMulti.update(fullMoveGlobal.entry.id, { scope: 'workspace', workspaces: [wsB, wsA] }, { allowAll: true }),
    (error) => error.code === 'limit' && /destination scope is full/.test(error.message),
  )
  assert.equal(fullMulti.list().find((entry) => entry.id === fullMoveGlobal.entry.id).scope, 'global')

  // persistence keeps every target, and legacy single-workspace entries still load
  const multiReloaded = storeMod.createMemoryStore({ file: multiFile, maxEntriesPerScope: 2, maxTextChars: 120 })
  const reloadedShared = multiReloaded.list().find((entry) => entry.id === shared.entry.id)
  assert.deepEqual(reloadedShared.workspaces, [wsA, wsB])
  assert.equal(reloadedShared.workspace, wsA)
  assert.match(multiReloaded.injection(wsB, 1500), /Share the lint configuration\./)
  const legacyWorkspaceFile = join(dir, 'legacy-workspace.json')
  writeFileSync(legacyWorkspaceFile, JSON.stringify({
    version: 1,
    entries: [{
      id: 'm-66666666', text: 'Legacy single workspace.', kind: 'fact', scope: 'workspace',
      workspace: wsA, createdAt: 1, updatedAt: 2, source: {},
    }],
  }), 'utf8')
  const legacyWorkspace = storeMod.createMemoryStore({ file: legacyWorkspaceFile })
  const legacyEntry = legacyWorkspace.list()[0]
  assert.deepEqual(legacyEntry.workspaces, [wsA])
  assert.equal(legacyEntry.workspace, wsA)
  assert.match(legacyWorkspace.injection(wsA), /Legacy single workspace\./)

  // ---- corrupt and partially invalid files ----
  const badFile = join(dir, 'bad.json')
  writeFileSync(badFile, '{"version":1,"entries":[', 'utf8')
  const warnings = []
  const recovered = storeMod.createMemoryStore({ file: badFile, logger: { warn: (message) => warnings.push(String(message)) } })
  assert.deepEqual(recovered.list(), [])
  assert.ok(warnings.some((line) => line.includes('unreadable store moved')))
  assert.equal(existsSync(badFile), false)
  assert.ok(readdirSync(dir).some((name) => name.startsWith('bad.json.corrupt-')))
  await recovered.remember({ text: 'Fresh start.', scope: 'global' })
  assert.equal(JSON.parse(readFileSync(badFile, 'utf8')).entries[0].text, 'Fresh start.')

  const mixedFile = join(dir, 'mixed.json')
  const good = { id: 'm-11111111', text: 'Valid note', kind: 'fact', scope: 'global', workspace: null, createdAt: 1, updatedAt: 2, source: {} }
  writeFileSync(mixedFile, JSON.stringify({ version: 1, entries: [good, { ...good, id: 'm-22222222', kind: 'bogus' }, { ...good, id: 'm-11111111', text: 'duplicate id' }] }), 'utf8')
  const mixedWarnings = []
  const mixed = storeMod.createMemoryStore({ file: mixedFile, logger: { warn: (message) => mixedWarnings.push(String(message)) } })
  assert.equal(mixed.list().length, 1)
  assert.equal(mixed.list()[0].text, 'Valid note')
  assert.ok(mixedWarnings.some((line) => line.includes('ignored 2 invalid')))
  assert.equal(readFileSync(mixedFile, 'utf8').includes('bogus'), true, 'load does not rewrite the file')

  // ---- unicode input is well formed, a BOM is not corruption, timestamps stay usable ----
  const surrogateFile = join(dir, 'surrogate.json')
  const surrogateStore = storeMod.createMemoryStore({ file: surrogateFile, maxTextChars: 80 })
  const surrogate = await surrogateStore.remember({ text: 'Bad \uD800 text', scope: 'global' })
  assert.equal(surrogate.entry.text.includes('\uFFFD'), true, 'lone surrogates are replaced on save')
  assert.equal(surrogate.entry.text.includes('\uD800'), false)
  writeFileSync(surrogateFile, JSON.stringify({
    version: 1,
    entries: [{ id: 'm-33333333', text: 'Loaded \uD800 text', kind: 'fact', scope: 'global', workspace: null, createdAt: 1, updatedAt: 2, source: {} }],
  }), 'utf8')
  const loadedSurrogate = storeMod.createMemoryStore({ file: surrogateFile })
  assert.equal(loadedSurrogate.list()[0].text, 'Loaded \uFFFD text')
  const unicodeFile = join(dir, 'unicode.json')
  const unicodeStore = storeMod.createMemoryStore({ file: unicodeFile, maxTextChars: 5 })
  const composed = await unicodeStore.remember({ text: 'cafe\u0301', scope: 'global' })
  assert.equal(composed.entry.text, 'caf\u00E9', 'decomposed text is stored in NFC')
  await assert.rejects(unicodeStore.remember({ text: '\u{1F600}\u{1F600}\u{1F600}', scope: 'global' }), /6 characters/)

  const bomFile = join(dir, 'bom.json')
  writeFileSync(bomFile, `\uFEFF${JSON.stringify({
    version: 1,
    entries: [{ id: 'm-44444444', text: 'BOM note', kind: 'fact', scope: 'global', workspace: null, createdAt: 1, updatedAt: 2, source: {} }],
  })}`, 'utf8')
  const bomStore = storeMod.createMemoryStore({ file: bomFile })
  assert.equal(bomStore.list().length, 1, 'a UTF-8 BOM does not quarantine the store')
  assert.equal(bomStore.list()[0].text, 'BOM note')

  const timestampFile = join(dir, 'timestamps.json')
  writeFileSync(timestampFile, JSON.stringify({
    version: 1,
    entries: [{
      id: 'm-55555555', text: 'Timestamp note', kind: 'fact', scope: 'global', workspace: null,
      createdAt: 1e300, updatedAt: 1e300, source: {},
    }],
  }), 'utf8')
  const timestampStore = storeMod.createMemoryStore({ file: timestampFile })
  const timestampEntry = timestampStore.list()[0]
  assert.ok(Number.isFinite(timestampEntry.updatedAt), 'an unusable timestamp falls back to a usable value')
  assert.equal(Number.isNaN(new Date(timestampEntry.updatedAt).getTime()), false)
  const timestampTool = (await import('../lib/tool.js')).createMemoryTool(timestampStore)
  const timestampSearch = await timestampTool.execute({ action: 'search' }, { signal: new AbortController().signal })
  assert.match(timestampSearch.text, /Timestamp note/)
  assert.match(timestampSearch.text, /\(updated \d{4}-\d{2}-\d{2}\)$/)

  // ---- a note that does not fit the remaining budget no longer blocks older notes ----
  const skipFile = join(dir, 'injection-skip.json')
  let skipClock = 1_800_000_000_000
  const skipStore = storeMod.createMemoryStore({ file: skipFile, maxTextChars: 400, now: () => skipClock++ })
  await skipStore.remember({ text: 'Small older global note.', scope: 'global' })
  await skipStore.remember({ text: 'x'.repeat(400), scope: 'global' })
  const skippedBudget = skipStore.injection(null, 600)
  assert.ok(skippedBudget.length <= 600)
  assert.match(skippedBudget, /Small older global note\./, 'an older note that fits is still recalled')
  assert.equal(skippedBudget.includes('xxxx'), false, 'the note that cannot fit is left out')
  assert.match(skippedBudget, /1 more note not shown/)
  // The older note is shown while the newer one that cannot fit is not, and the footer says so.
  assert.match(skippedBudget, /1 more note not shown; they may be newer than the notes above\. Use the memory tool to search\.\)$/)

  // ---- missing ids are not-found, including short prefixes ----
  await assert.rejects(store.update('m-1', { text: 'x' }), (error) => error.code === 'not-found')
  await assert.rejects(store.forget('zzz'), (error) => error.code === 'not-found')

  // ---- empty/whitespace cwd never matches host process.cwd() ----
  const hostCwdFile = join(dir, 'host-cwd.json')
  const hostCwdStore = storeMod.createMemoryStore({ file: hostCwdFile, maxEntriesPerScope: 5, maxTextChars: 80, now })
  const hostCwdNote = await hostCwdStore.remember({ text: 'Host cwd secret note.', scope: 'workspace', workspace: process.cwd() })
  assert.equal(hostCwdStore.search({ query: 'Host cwd', cwd: '' }).total, 0)
  assert.equal(hostCwdStore.search({ query: 'Host cwd', cwd: '   ' }).total, 0)
  assert.equal(hostCwdStore.injection(''), '')
  assert.equal(hostCwdStore.injection('   '), '')
  await assert.rejects(hostCwdStore.update(hostCwdNote.entry.id, { text: 'tampered' }, { cwd: '' }), (error) => error.code === 'not-found')
  await assert.rejects(hostCwdStore.forget(hostCwdNote.entry.id, { cwd: '   ' }), (error) => error.code === 'not-found')
  assert.equal(hostCwdStore.injection(`  ${process.cwd()}  `).includes('Host cwd secret note.'), true)
  assert.match(hostCwdStore.injection(`  ${process.cwd()}  `), /Workspace notes \([^\s].*[^\s]\)/)

  // ---- loaded entries are normalized to NFC for duplicate detection ----
  const nfdFile = join(dir, 'nfd-loaded.json')
  writeFileSync(nfdFile, JSON.stringify({
    version: 1,
    entries: [{
      id: 'm-77777777', text: 'cafe\u0301 au lait', kind: 'preference', scope: 'global',
      workspace: null, createdAt: 1, updatedAt: 2, source: {},
    }],
  }), 'utf8')
  const nfdStore = storeMod.createMemoryStore({ file: nfdFile, maxTextChars: 80, now })
  assert.equal(nfdStore.list()[0].text, 'caf\u00E9 au lait')
  const nfdDup = await nfdStore.remember({ text: 'cafe\u0301 au lait', scope: 'global' })
  assert.equal(nfdDup.duplicate, true)
  assert.equal(nfdDup.entry.id, 'm-77777777')

  // ---- non-positive store limits fall back to safe defaults ----
  const badLimitFile = join(dir, 'bad-limits.json')
  const badLimitStore = storeMod.createMemoryStore({ file: badLimitFile, maxEntriesPerScope: 0, maxTextChars: -5 })
  assert.equal(badLimitStore.maxEntriesPerScope, storeMod.DEFAULT_MAX_ENTRIES)
  assert.equal(badLimitStore.maxTextChars, storeMod.DEFAULT_MAX_TEXT_CHARS)
  await badLimitStore.remember({ text: 'First survives.', scope: 'global' })
  await badLimitStore.remember({ text: 'Second coexists.', scope: 'global' })
  assert.equal(badLimitStore.counts().global, 2)

  // ---- multi-keyword CJK search matches unspaced stored text ----
  const cjkFile = join(dir, 'cjk.json')
  const cjkStore = storeMod.createMemoryStore({ file: cjkFile, maxTextChars: 80, now })
  const zh = await cjkStore.remember({ text: '偏好使用简洁的中文回复', kind: 'preference', scope: 'global' })
  assert.equal(cjkStore.search({ query: '中文 回复' }).items[0]?.id, zh.entry.id)
  assert.equal(cjkStore.search({ query: '简洁 中文' }).items[0]?.id, zh.entry.id)

  // ---- DSH 0.4 canonical workspace ids ----
  const idFile = join(dir, 'workspace-ids.json')
  const idA = '0b6f5d1e-1111-4a2b-8c3d-000000000001'
  const idB = '0b6f5d1e-2222-4a2b-8c3d-000000000002'
  const idC = '0b6f5d1e-3333-4a2b-8c3d-000000000003'
  const idStore = storeMod.createMemoryStore({ file: idFile, maxEntriesPerScope: 2, maxTextChars: 80, now })
  const idNote = await idStore.remember({ text: 'Shared workspace note.', kind: 'decision', scope: 'workspace', workspaceIds: [idB, idA, idB] })
  assert.deepEqual(idNote.entry.workspaceIds, [idA, idB].sort())
  assert.deepEqual(idNote.entry.workspaces, [])
  assert.equal(idNote.entry.workspace, null)
  const idDuplicate = await idStore.remember({ text: 'shared workspace note.', scope: 'workspace', workspaceIds: [idA, idB] })
  assert.equal(idDuplicate.duplicate, true)
  assert.equal(idDuplicate.entry.id, idNote.entry.id)
  assert.equal((await idStore.remember({ text: 'Shared workspace note.', scope: 'workspace', workspaceIds: [idA] })).duplicate, false)
  const contextA = { workspaceIds: [idA], paths: [], label: 'Alpha' }
  const contextB = { workspaceIds: [idB], paths: [], label: 'Beta' }
  assert.equal(idStore.search({ query: 'Shared workspace', workspace: contextA }).total, 2)
  assert.equal(idStore.search({ query: 'Shared workspace', workspace: { workspaceIds: [idC], paths: [] } }).total, 0)
  assert.match(idStore.injection(contextA), /Workspace notes \(Alpha\)/)
  assert.match(idStore.injection(contextA), /Shared workspace note\./)
  assert.doesNotMatch(idStore.injection({ workspaceIds: [idC], paths: [] }), /Shared workspace note\./)
  await assert.rejects(
    idStore.update(idNote.entry.id, { workspaceIds: [idC] }, { workspace: contextA }),
    /only move to Global or to the current workspace/,
  )
  const retargetedId = await idStore.update(idNote.entry.id, { workspaceIds: [idC, idA] }, { allowAll: true })
  assert.deepEqual(retargetedId.workspaceIds, [idA, idC].sort())
  assert.deepEqual(JSON.parse(readFileSync(idFile, 'utf8')).entries.find((entry) => entry.id === idNote.entry.id).workspaceIds, [idA, idC].sort())
  const clearedId = await idStore.update(idNote.entry.id, { workspaceIds: null }, { workspace: contextA })
  assert.equal(clearedId.scope, 'global')
  assert.deepEqual(clearedId.workspaceIds, [])
  await assert.rejects(idStore.remember({ text: 'x', scope: 'workspace', workspaceIds: [] }), /workspace id is required/)
  await assert.rejects(idStore.remember({ text: 'x', scope: 'workspace', workspaceIds: [idA], workspace: wsA }), /not both/)
  await assert.rejects(idStore.update(clearedId.id, { scope: 'workspace', workspaceIds: [] }, { allowAll: true }), /workspace id is required/)

  // ---- version 1 path notes migrate to workspace ids, unresolved paths stay readable ----
  const migrateFile = join(dir, 'migrate-v1.json')
  writeFileSync(migrateFile, JSON.stringify({
    version: 1,
    entries: [
      { id: 'm-10000001', text: 'AlphaUnique Known note.', kind: 'fact', scope: 'workspace', workspace: wsA, workspaces: [wsA], createdAt: 10, updatedAt: 10, source: {} },
      { id: 'm-10000002', text: 'BetaUnique Known note.', kind: 'fact', scope: 'workspace', workspace: wsB, workspaces: [wsB], createdAt: 20, updatedAt: 20, source: {} },
      { id: 'm-10000003', text: 'Unregistered folder note.', kind: 'fact', scope: 'workspace', workspace: join(dir, 'unknown-project'), workspaces: [join(dir, 'unknown-project')], createdAt: 30, updatedAt: 30, source: {} },
      { id: 'm-10000004', text: 'Global v1 note.', kind: 'fact', scope: 'global', createdAt: 40, updatedAt: 40, source: {} },
    ],
  }), 'utf8')
  const migrateStore = storeMod.createMemoryStore({ file: migrateFile, maxEntriesPerScope: 10, maxTextChars: 80, now })
  assert.equal(migrateStore.list().length, 4)
  assert.deepEqual(migrateStore.list().find((entry) => entry.id === 'm-10000001').workspaceIds, [])
  const migrateResult = await migrateStore.migrateLegacyWorkspaces((paths) => {
    if (paths.length === 1 && paths[0] === wsA) return [idA]
    if (paths.length === 1 && paths[0] === wsB) return [idB]
    return undefined
  })
  assert.deepEqual(migrateResult, { changed: true, migrated: 2, remainingLegacy: 1 })
  const migratedDisk = JSON.parse(readFileSync(migrateFile, 'utf8'))
  assert.equal(migratedDisk.version, 2)
  assert.deepEqual(migratedDisk.entries.find((entry) => entry.id === 'm-10000001').workspaceIds, [idA])
  assert.equal(migratedDisk.entries.find((entry) => entry.id === 'm-10000001').workspaces, undefined)
  assert.deepEqual(migratedDisk.entries.find((entry) => entry.id === 'm-10000003').workspaces, [join(dir, 'unknown-project')])
  const reopened = storeMod.createMemoryStore({ file: migrateFile, maxEntriesPerScope: 10, maxTextChars: 80, now })
  assert.equal(reopened.search({ query: 'AlphaUnique', workspace: { workspaceIds: [idA], paths: [] } }).total, 1)
  assert.equal(reopened.search({ query: 'BetaUnique', workspace: { workspaceIds: [idA], paths: [] } }).total, 0)
  assert.equal(reopened.search({ query: 'Unregistered folder', cwd: join(dir, 'unknown-project') }).total, 1)
  assert.match(reopened.injection({ workspaceIds: [idA], paths: [], label: 'Alpha' }), /AlphaUnique Known note\./)
  assert.equal(reopened.injection({ workspaceIds: [idC], paths: [] }).includes('AlphaUnique Known note.'), false)
  const secondMigration = await reopened.migrateLegacyWorkspaces((paths) => (paths[0] === join(dir, 'unknown-project') ? undefined : [idC]))
  assert.equal(secondMigration.changed, false)
  assert.equal(secondMigration.migrated, 0)
  assert.equal(secondMigration.remainingLegacy, 1)

  // ---- tool works with DSH 0.4 workspace ids and human labels ----
  const { createMemoryTool } = await import('../lib/tool.js')
  const toolContext = { id: 'session-1', header: { cwd: wsA } }
  const toolExec = { agent: { id: 'session-1', session: toolContext }, signal: new AbortController().signal }
  const idToolStore = storeMod.createMemoryStore({ file: join(dir, 'tool-ids.json'), maxEntriesPerScope: 10, maxTextChars: 120, now })
  const idTool = createMemoryTool(idToolStore, {
    resolveWorkspace: () => ({ workspaceIds: [idA], paths: [wsA], cwd: wsA, label: 'Alpha' }),
    workspaceLabel: (workspaceId) => (workspaceId === idA ? 'Alpha' : workspaceId),
  })
  const toolSaved = await idTool.execute({ action: 'remember', text: 'Tool workspace id note.' }, toolExec)
  assert.match(toolSaved.text, /^Saved memory \[m-[^\]]+\] \(fact, workspace Alpha\):/)
  const toolEntry = idToolStore.list()[0]
  assert.deepEqual(toolEntry.workspaceIds, [idA])
  const toolSearched = await idTool.execute({ action: 'search', query: 'workspace id' }, toolExec)
  assert.match(toolSearched.text, /Tool workspace id note\./)
  const toolUpdated = await idTool.execute({ action: 'update', id: toolEntry.id, text: 'Tool workspace id note updated.' }, toolExec)
  assert.match(toolUpdated.text, /\(fact, workspace Alpha\): Tool workspace id note updated\./)
  const toolForgot = await idTool.execute({ action: 'forget', id: toolEntry.id }, toolExec)
  assert.match(toolForgot.text, /^Forgot \[m-[^\]]+\] \(fact, workspace Alpha\):/)

  console.log('memory store tests: all assertions passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
