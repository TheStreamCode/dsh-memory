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
  await assert.rejects(store.remember({ text: 'x', scope: 'workspace' }), /workspace path is required/)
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
  assert.equal(parsed.version, 1)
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

  console.log('memory store tests: all assertions passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
