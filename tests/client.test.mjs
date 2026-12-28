import assert from 'node:assert/strict'

let captured = null
globalThis.window = { __ModuleLoader__: { load(spec) { captured = spec } } }
await import('../client.js')

assert.equal(captured.id, '@thestreamcode/dsh-memory')

// A minimal hooks shim: the top-level page receives the requested initial states,
// nested components use their own defaults. No DOM is needed for this smoke test.
let override = null
let componentOverrides = null
let hookIndex = 0
const calls = []
const stateUpdates = []

const React = {
  createElement(type, props, ...children) {
    calls.push(type)
    if (typeof type === 'function') {
      const savedOverride = override
      const savedComponentOverrides = componentOverrides
      const savedIndex = hookIndex
      override = componentOverrides?.get(type.name) ?? null
      hookIndex = 0
      const rendered = type({ ...(props ?? {}), children })
      override = savedOverride
      componentOverrides = savedComponentOverrides
      hookIndex = savedIndex
      return rendered
    }
    return { type, props: props ?? {}, children }
  },
  useState(initial) {
    const index = hookIndex++
    const setter = (next) => { stateUpdates.push({ index, next }) }
    if (override !== null && index < override.length && override[index] !== undefined) {
      return [override[index], setter]
    }
    return [typeof initial === 'function' ? initial() : initial, setter]
  },
  useEffect() {},
  useLayoutEffect() {},
  useRef(initial) { return { current: initial } },
  useCallback(fn) { return fn },
  useMemo(fn) { return fn() },
}

const plugin = captured.factory((name) => {
  assert.equal(name, 'react')
  return React
})
assert.deepEqual(plugin.inject, ['slots', 'locale'])

const registered = []
let dictionaries = null
const locale = {
  register(namespace, dicts) {
    assert.equal(namespace, 'dsh-memory')
    dictionaries = dicts
    return () => {}
  },
  bind(namespace) {
    assert.equal(namespace, 'dsh-memory')
    return translate
  },
  getSnapshot() {
    return { active: 'en', locales: [], revision: 0 }
  },
}
function translate(key, params) {
  let template = dictionaries.en[key]
  assert.equal(typeof template, 'string', `missing key ${key}`)
  if (params !== null && params !== undefined) {
    for (const [name, value] of Object.entries(params)) template = template.replaceAll(`{${name}}`, String(value))
  }
  return template
}
plugin.apply({
  effect(fn) { fn(); return () => {} },
  locale,
  slots: {
    inject(slotName, callback) { callback() },
    register(options, component) {
      registered.push({ options, component })
      return () => {}
    },
  },
})
assert.equal(registered.length, 2)
assert.equal(registered[0].options.name, 'sidebar.panellist')
assert.equal(registered[0].options.id, 'memory')
assert.equal(registered[0].options.order, 26)
assert.equal(registered[0].options.label(), 'Memory')
assert.equal(registered[1].options.name, 'main')
assert.equal(registered[1].options.key, 'memory')
assert.equal(registered[1].options.locale, 'dsh-memory')

const icon = registered[0].component({ size: 18 })
assert.equal(icon.type, 'svg')
assert.equal(icon.props.width, 18)
assert.equal(icon.props['aria-hidden'], true)

const entryA = {
  id: 'm-aaaaaaaa',
  text: 'Prefer concise Italian replies.',
  kind: 'preference',
  scope: 'global',
  workspace: null,
  createdAt: 1766000000000,
  updatedAt: 1766000001000,
  source: { sessionId: 'abcdef1234567890' },
}
const entryB = {
  id: 'm-bbbbbbbb',
  text: 'Keep the built-in HTTP fetch provider.',
  kind: 'decision',
  scope: 'workspace',
  workspace: 'C:\\work\\project-a',
  createdAt: 1766000002000,
  updatedAt: 1766000003000,
  source: { origin: 'ui' },
}
const limits = { maxEntriesPerScope: 100, maxTextChars: 400 }

function state(entries, changes = {}) {
  const values = new Array(11)
  values[0] = entries
  values[1] = limits
  values[2] = false
  values[3] = ''
  for (const [key, value] of Object.entries(changes)) values[Number(key)] = value
  return values
}

function renderTree(values, options = {}) {
  override = values
  componentOverrides = options.componentOverrides ?? null
  hookIndex = 0
  const tree = registered[1].component(options.props ?? {})
  override = null
  componentOverrides = null
  hookIndex = 0
  return tree
}

function render(values, options) {
  return JSON.stringify(renderTree(values, options))
}

function findNodes(node, predicate, found = []) {
  if (Array.isArray(node)) {
    for (const child of node) findNodes(child, predicate, found)
  } else if (node && typeof node === 'object') {
    if (predicate(node)) found.push(node)
    findNodes(node.children, predicate, found)
  }
  return found
}

function workspaceCheckboxes(tree) {
  return findNodes(tree, (node) => node.type === 'input' && node.props.type === 'checkbox')
}

const loading = render(state([], { 2: true }))
assert.match(loading, /Loading memory/)
assert.match(loading, /"aria-label":"Memory"/)
assert.equal(calls.includes('style'), true)

// Native select popups do not inherit the select's background; option rows need
// their own themed colors so dark-theme text is readable in the open list.
const styleTree = renderTree(state([]))
const styleSheet = findNodes(styleTree, (node) => node.type === 'style')[0].children[0]
assert.match(styleSheet, /\.dm-select \{[^}]*background: var\(--dsw-alias-bg-layer-1\)/)
assert.match(styleSheet, /\.dm-select option \{[^}]*background: var\(--dsw-alias-bg-layer-1\)/)
assert.match(styleSheet, /\.dm-select option \{[^}]*color: var\(--dsw-alias-label-primary\)/)

const empty = render(state([]))
assert.match(empty, /Nothing remembered yet\./)
assert.match(empty, /0 notes/)
assert.match(empty, /Add a note/)
assert.match(empty, /dm-empty-glyph/)

const failed = render(state([], { 3: 'The Memory service is unavailable.' }))
assert.match(failed, /The Memory service is unavailable\./)
assert.match(failed, /"role":"alert"/)
assert.match(failed, /Retry/)

const loaded = render(state([entryA, entryB]))
assert.match(loaded, /2 notes/)
assert.match(loaded, /Prefer concise Italian replies\./)
assert.match(loaded, /Keep the built-in HTTP fetch provider\./)
assert.match(loaded, /Global/)
assert.match(loaded, /project-a/)
assert.match(loaded, /Session abcdef12/)
assert.match(loaded, /Added on this page/)
assert.match(loaded, /Preference/)
assert.match(loaded, /Decision/)
assert.match(loaded, /Filter notes/)
assert.match(loaded, /Edit note: Prefer concise Italian replies\./)
assert.match(loaded, /Delete note: Keep the built-in HTTP fetch provider\./)
assert.match(loaded, /Updated /)
assert.equal(loaded.includes('New note text'), false)

const adding = render(state([entryA, entryB], { 4: true }))
assert.match(adding, /"className":"dm-composer"/)
assert.match(adding, /New note text/)
assert.match(adding, /A preference, decision or fact worth keeping/)
assert.match(adding, /Add note/)
assert.match(adding, /Close editor/)
assert.match(adding, /"aria-expanded":true/)
assert.equal(adding.includes('Add a note'), false, 'the empty-state CTA is hidden while adding')

const editing = render(state([entryA, entryB], { 5: entryA.id }))
assert.match(editing, /Edit note m-aaaaaaaa/)
assert.match(editing, /"aria-label":"Note text"/)
assert.match(editing, /Save changes/)
assert.match(editing, /Cancel/)

const confirming = render(state([entryA, entryB], { 6: entryB.id }))
assert.match(confirming, /Delete this note\?/)
assert.match(confirming, /Delete note: Keep the built-in HTTP fetch provider\./)
// "Deleting..." is only rendered when the busy prop is true; here the buttons say Delete.
assert.equal(confirming.includes('Deleting…'), false)

const filtered = render(state([entryA, entryB], { 9: 'tabs' }))
assert.match(filtered, /No notes match \\"tabs\\"\./)
assert.match(filtered, /Clear filter/)
assert.match(filtered, /0 of 2 notes/)

const filteredHit = render(state([entryA, entryB], { 9: 'http' }))
assert.match(filteredHit, /Keep the built-in HTTP fetch provider\./)
assert.equal(filteredHit.includes('Prefer concise Italian replies.'), false)
assert.match(filteredHit, /1 of 2 notes/)

const one = render(state([entryA]))
assert.match(one, /1 note/)
assert.equal(one.includes('2 notes'), false)
assert.match(loaded, /"className":"dm-notice"/)

// The character counter is exposed to assistive tech and referenced by its textarea.
const addingTree = renderTree(state([entryA, entryB], { 4: true }))
const addForm = findNodes(addingTree, (node) => node.type === 'form' && node.props.className === 'dm-composer')[0]
const addTextArea = findNodes(addingTree, (node) => node.type === 'textarea' && node.props['aria-label'] === 'New note text')[0]
assert.equal(addTextArea.props['aria-describedby'], 'dm-add-count')
assert.equal(addTextArea.props.onKeyDown, undefined, 'Escape is handled at the form level')
assert.ok(findNodes(addingTree, (node) => node.props.id === 'dm-add-count' && node.props.className === 'dm-counter').length === 1)
assert.equal(findNodes(addingTree, (node) => node.props.id === 'dm-add-count')[0].props['aria-hidden'], undefined)
let addEscapePrevented = false
addForm.props.onKeyDown({ key: 'Escape', preventDefault() { addEscapePrevented = true } })
assert.equal(addEscapePrevented, true)
addForm.props.onKeyDown({ key: 'a', preventDefault() { throw new Error('non-Escape keys must pass through') } })

// Registered DSH workspaces are offered as scopes even before any workspace note
// exists, so the page can create the first workspace-scoped note.
const registeredWorkspace = {
  workspaceId: 'workspace-1',
  path: 'C:\\work\\project-z',
  title: 'Project Z',
  sessionIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}
const secondRegisteredWorkspace = {
  workspaceId: 'workspace-2',
  path: 'C:\\work\\project-b',
  title: 'Project B',
  sessionIds: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
}
const registeredAddTree = renderTree(state([entryA], { 4: true }), {
  props: {
    useWorkspaces: (selector) => selector({ items: [registeredWorkspace, secondRegisteredWorkspace] }),
  },
  componentOverrides: new Map([[
    'AddNote',
    [undefined, undefined, 'workspace', ['id:workspace-1', 'id:workspace-2']],
  ]]),
})
const registeredScope = findNodes(registeredAddTree,
  (node) => node.type === 'select' && node.props['aria-label'] === 'Scope')[0]
assert.ok(registeredScope, 'the Scope selector is shown when DSH has a registered workspace')
assert.deepEqual(
  findNodes(registeredScope, (node) => node.type === 'option').map((node) => node.props.value),
  ['global', 'workspace'],
)
const addWorkspaceGroup = findNodes(registeredAddTree,
  (node) => node.props?.role === 'group' && node.props['aria-label'] === 'Workspaces')[0]
assert.ok(addWorkspaceGroup, 'the Workspaces checkbox group is shown for workspace scope')
const addWorkspaceCheckboxes = workspaceCheckboxes(addWorkspaceGroup)
assert.deepEqual(addWorkspaceCheckboxes.map((node) => node.props.value),
  ['id:workspace-2', 'id:workspace-1'])
assert.deepEqual(addWorkspaceCheckboxes.map((node) => node.props.checked), [true, true])
assert.ok(findNodes(addWorkspaceGroup,
  (node) => node.type === 'span' && node.children.join('') === 'Project Z').length === 1)
assert.ok(findNodes(addWorkspaceGroup,
  (node) => node.type === 'span' && node.children.join('') === 'Project B').length === 1)
stateUpdates.length = 0
addWorkspaceCheckboxes[0].props.onChange({ target: { checked: false } })
const toggleUpdate = stateUpdates.filter((update) => update.index === 3).at(-1)
assert.equal(typeof toggleUpdate?.next, 'function', 'unchecking a workspace updates the selection')
assert.deepEqual(
  toggleUpdate.next(['id:workspace-2', 'id:workspace-1']),
  ['id:workspace-1'],
)

const multiEntry = {
  id: 'm-cccccccc',
  text: 'Use one shared lint configuration.',
  kind: 'decision',
  scope: 'workspace',
  workspace: 'C:\\work\\project-a',
  workspaces: ['C:\\work\\project-a', registeredWorkspace.path],
  createdAt: 1766000004000,
  updatedAt: 1766000005000,
  source: { origin: 'ui' },
}
const multiTree = renderTree(state([multiEntry]))
assert.equal(findNodes(multiTree, (node) => node.type === 'article' && node.props.className === 'dm-note').length, 1,
  'a note targeting two workspaces is listed once')
assert.ok(findNodes(multiTree,
  (node) => node.type === 'section' && node.props['aria-label'] === 'Workspace project-a, project-z notes').length === 1)
const multiGroupPath = findNodes(multiTree, (node) => node.props.className === 'dm-group-path')[0]
assert.equal(multiGroupPath.props.title, 'C:\\work\\project-a, C:\\work\\project-z')
assert.equal(multiGroupPath.children.join(''), 'C:\\work\\project-a, C:\\work\\project-z')
assert.match(render(state([multiEntry, entryB], { 9: 'project-z' })), /Use one shared lint configuration\./)

const editingTree = renderTree(state([entryA, entryB], { 5: entryA.id }))
const editForm = findNodes(editingTree, (node) => node.type === 'form' && node.props.className === 'dm-edit-row')[0]
const editTextArea = findNodes(editingTree, (node) => node.type === 'textarea' && node.props['aria-label'] === 'Note text')[0]
assert.equal(editTextArea.props['aria-describedby'], 'dm-edit-count-m-aaaaaaaa')
assert.equal(editTextArea.props.onKeyDown, undefined)
assert.equal(findNodes(editingTree, (node) => node.props.id === 'dm-edit-count-m-aaaaaaaa')[0].props['aria-hidden'], undefined)
let editEscapePrevented = false
editForm.props.onKeyDown({ key: 'Escape', preventDefault() { editEscapePrevented = true } })
assert.equal(editEscapePrevented, true)

// The edit form exposes Scope and Workspace, using registered DSH workspaces
// alongside paths found in stored notes and falling back without the hook.
const editWorkspaceTree = renderTree(state([entryA, entryB], { 5: entryB.id }), {
  props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
})
const editWorkspaceScope = findNodes(editWorkspaceTree,
  (node) => node.type === 'select' && node.props['aria-label'] === 'Scope')[0]
assert.ok(editWorkspaceScope, 'the Scope selector is shown when editing a workspace note')
assert.equal(editWorkspaceScope.props.value, 'workspace')
assert.deepEqual(
  findNodes(editWorkspaceScope, (node) => node.type === 'option').map((node) => node.props.value),
  ['global', 'workspace'],
)
const editWorkspaceCheckboxes = workspaceCheckboxes(editWorkspaceTree)
assert.deepEqual(editWorkspaceCheckboxes.map((node) => node.props.value),
  ['id:workspace-1', `path:${entryB.workspace}`])
assert.deepEqual(editWorkspaceCheckboxes.map((node) => node.props.checked), [false, true])
assert.deepEqual(
  findNodes(editWorkspaceTree,
    (node) => node.props.className === 'dm-workspace-option'
      && node.children.some((child) => child.type === 'span')).map((node) => node.children.at(-1).children.join('')),
  ['Project Z', 'project-a'],
)

const editMultiTree = renderTree(state([multiEntry], { 5: multiEntry.id }), {
  props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
})
assert.deepEqual(workspaceCheckboxes(editMultiTree).map((node) => node.props.value),
  ['id:workspace-1', `path:${multiEntry.workspaces[0]}`])
assert.deepEqual(workspaceCheckboxes(editMultiTree).map((node) => node.props.checked), [true, true])

// Canonical DSH 0.4 notes group and display by workspace title, while two
// workspaces sharing a directory remain distinct.
const canonicalEntry = {
  id: 'm-dddddddd',
  text: 'Canonical workspace note.',
  kind: 'fact',
  scope: 'workspace',
  workspaceIds: ['workspace-1'],
  workspaces: [],
  workspace: null,
  createdAt: 1766000006000,
  updatedAt: 1766000007000,
  source: { origin: 'ui' },
}
const canonicalTree = renderTree(state([canonicalEntry], { 5: canonicalEntry.id }), {
  props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
})
assert.ok(findNodes(canonicalTree,
  (node) => node.type === 'section' && node.props['aria-label'] === 'Workspace Project Z notes').length === 1)
assert.equal(findNodes(canonicalTree, (node) => node.props.className === 'dm-group-path')[0].props.title, registeredWorkspace.path)
assert.deepEqual(workspaceCheckboxes(canonicalTree).map((node) => node.props.value), ['id:workspace-1'])
const sharedDirectoryA = { ...registeredWorkspace, workspaceId: 'workspace-shared-a', title: 'Alpha' }
const sharedDirectoryB = { ...secondRegisteredWorkspace, workspaceId: 'workspace-shared-b', title: 'Beta', path: registeredWorkspace.path }
const sharedNoteA = { ...canonicalEntry, id: 'm-dddddddd', workspaceIds: ['workspace-shared-a'] }
const sharedNoteB = { ...canonicalEntry, id: 'm-eeeeeeee', text: 'Only Beta shared note.', workspaceIds: ['workspace-shared-b'] }
const sharedTree = renderTree(state([sharedNoteA, sharedNoteB]), {
  props: { useWorkspaces: (selector) => selector({ items: [sharedDirectoryA, sharedDirectoryB] }) },
})
assert.equal(findNodes(sharedTree, (node) => node.type === 'article' && node.props.className === 'dm-note').length, 2)
assert.ok(findNodes(sharedTree, (node) => node.type === 'section' && node.props['aria-label'] === 'Workspace Alpha notes').length === 1)
assert.ok(findNodes(sharedTree, (node) => node.type === 'section' && node.props['aria-label'] === 'Workspace Beta notes').length === 1)

const editGlobalTree = renderTree(state([entryA], { 5: entryA.id }), {
  props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
})
const editGlobalScope = findNodes(editGlobalTree,
  (node) => node.type === 'select' && node.props['aria-label'] === 'Scope')[0]
assert.ok(editGlobalScope, 'the Scope selector is shown editing a global note when a workspace exists')
assert.equal(editGlobalScope.props.value, 'global')
assert.equal(workspaceCheckboxes(editGlobalTree).length, 0, 'the Workspace checkboxes appear only in workspace scope')

const editNoWorkspaceTree = renderTree(state([entryA], { 5: entryA.id }))
assert.equal(
  findNodes(editNoWorkspaceTree, (node) => node.type === 'select' && node.props['aria-label'] === 'Scope').length,
  0,
  'no scope selector is offered without a workspace target',
)

// Saving from the edit form PATCHes text, kind and the selected scope/workspace.
const requests = []
const originalFetch = globalThis.fetch
globalThis.fetch = async (url, init) => {
  requests.push({
    url: String(url),
    method: init?.method,
    body: init?.body === undefined ? undefined : JSON.parse(init.body),
  })
  return { ok: true, json: async () => ({ ok: true, entry: entryA }) }
}
try {
  const movedGlobalTree = renderTree(state([entryA], { 5: entryA.id }), {
    props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
    componentOverrides: new Map([['EditNote', [undefined, undefined, 'workspace', ['id:workspace-1']]]]),
  })
  const movedGlobalForm = findNodes(movedGlobalTree,
    (node) => node.type === 'form' && node.props.className === 'dm-edit-row')[0]
  assert.deepEqual(workspaceCheckboxes(movedGlobalTree).map((node) => node.props.checked), [true])
  assert.equal(
    findNodes(movedGlobalTree, (node) => node.type === 'button' && node.props.type === 'submit')[0].props.disabled,
    false,
  )
  await movedGlobalForm.props.onSubmit({ preventDefault() {} })
  assert.equal(requests.length, 1)
  assert.match(requests[0].url, /\/entries\/m-aaaaaaaa$/)
  assert.equal(requests[0].method, 'PATCH')
  assert.deepEqual(requests[0].body, {
    text: entryA.text, kind: entryA.kind, scope: 'workspace', workspaceIds: ['workspace-1'],
  })

  const promotedTree = renderTree(state([entryB], { 5: entryB.id }), {
    props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
    componentOverrides: new Map([['EditNote', [undefined, undefined, 'global', undefined]]]),
  })
  const promotedForm = findNodes(promotedTree,
    (node) => node.type === 'form' && node.props.className === 'dm-edit-row')[0]
  assert.equal(workspaceCheckboxes(promotedTree).length, 0, 'switching to global hides the Workspace checkboxes')
  await promotedForm.props.onSubmit({ preventDefault() {} })
  assert.equal(requests.length, 2)
  assert.match(requests[1].url, /\/entries\/m-bbbbbbbb$/)
  assert.deepEqual(requests[1].body, { text: entryB.text, kind: entryB.kind, scope: 'global' })

  const retargetedTree = renderTree(state([entryB], { 5: entryB.id }), {
    props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
    componentOverrides: new Map([['EditNote', [undefined, undefined, 'workspace', ['id:workspace-1']]]]),
  })
  const retargetedForm = findNodes(retargetedTree,
    (node) => node.type === 'form' && node.props.className === 'dm-edit-row')[0]
  await retargetedForm.props.onSubmit({ preventDefault() {} })
  assert.equal(requests.length, 3)
  assert.deepEqual(requests[2].body, {
    text: entryB.text, kind: entryB.kind, scope: 'workspace', workspaceIds: ['workspace-1'],
  })

  const multiAddTree = renderTree(state([entryA], { 4: true }), {
    props: {
      useWorkspaces: (selector) => selector({ items: [registeredWorkspace, secondRegisteredWorkspace] }),
    },
    componentOverrides: new Map([[
      'AddNote',
      ['Shared workflow rule.', undefined, 'workspace', ['id:workspace-1', 'id:workspace-2']],
    ]]),
  })
  const multiAddForm = findNodes(multiAddTree,
    (node) => node.type === 'form' && node.props.className === 'dm-composer')[0]
  await multiAddForm.props.onSubmit({ preventDefault() {} })
  assert.equal(requests.length, 4)
  assert.equal(requests[3].method, 'POST')
  assert.deepEqual(requests[3].body, {
    text: 'Shared workflow rule.',
    kind: 'fact',
    scope: 'workspace',
    workspaceIds: ['workspace-1', 'workspace-2'],
  })

  const legacyTree = renderTree(state([entryB], { 5: entryB.id }), {
    componentOverrides: new Map([[
      'EditNote',
      ['Legacy workspace note updated.', undefined, 'workspace', [`path:${entryB.workspace}`]],
    ]]),
  })
  const legacyForm = findNodes(legacyTree,
    (node) => node.type === 'form' && node.props.className === 'dm-edit-row')[0]
  assert.deepEqual(workspaceCheckboxes(legacyTree).map((node) => node.props.value), [`path:${entryB.workspace}`])
  await legacyForm.props.onSubmit({ preventDefault() {} })
  assert.equal(requests.length, 5)
  assert.deepEqual(requests[4].body, {
    text: 'Legacy workspace note updated.', kind: entryB.kind, scope: 'workspace', workspaces: [entryB.workspace],
  })
} finally {
  globalThis.fetch = originalFetch
}

// A rejected move to a full destination shows move-specific copy, not the add-note limit copy.
const limitRequests = []
globalThis.fetch = async (url, init) => {
  limitRequests.push({ url: String(url), method: init?.method, body: JSON.parse(init.body) })
  return {
    ok: false,
    status: 409,
    json: async () => ({
      ok: false,
      error: 'limit',
      message: 'The destination scope is full. Delete a note before moving this note.',
    }),
  }
}
try {
  stateUpdates.length = 0
  const fullDestinationTree = renderTree(state([entryB], { 5: entryB.id }), {
    props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
    componentOverrides: new Map([['EditNote', [undefined, undefined, 'workspace', ['id:workspace-1']]]]),
  })
  const fullDestinationForm = findNodes(fullDestinationTree,
    (node) => node.type === 'form' && node.props.className === 'dm-edit-row')[0]
  await fullDestinationForm.props.onSubmit({ preventDefault() {} })
  assert.equal(limitRequests.length, 1)
  assert.match(limitRequests[0].url, /\/entries\/m-bbbbbbbb$/)
  assert.equal(limitRequests[0].method, 'PATCH')
  const errorUpdate = stateUpdates.filter((update) => update.index === 5).at(-1)
  assert.deepEqual(errorUpdate?.next, { key: 'error.moveLimit' })
  const fullErrorTree = renderTree(state([entryB], { 5: entryB.id }), {
    props: { useWorkspaces: (selector) => selector({ items: [registeredWorkspace] }) },
    componentOverrides: new Map([[
      'EditNote', [undefined, undefined, 'workspace', ['id:workspace-1'], undefined, { key: 'error.moveLimit' }],
    ]]),
  })
  const fullError = findNodes(fullErrorTree, (node) => node.props.className === 'dm-form-error')[0]
  assert.deepEqual(fullError.children, ['The destination scope is full. Delete a note there before moving this note.'])
  assert.equal(JSON.stringify(fullErrorTree).includes('before adding another'), false)
} finally {
  globalThis.fetch = originalFetch
}

// A malformed timestamp cannot take the whole page down.
const badTime = render(state([{ ...entryA, createdAt: Number.MAX_VALUE, updatedAt: Number.MAX_VALUE }]))
assert.match(badTime, /Updated Unknown date/)
assert.match(badTime, /Last updated Unknown date/)

console.log('memory client smoke test: all assertions passed')
