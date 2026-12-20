import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Locale regression suite for the Memory client: dictionary parity across the
// eight DSH interface locales, placeholder preservation, locale-aware date
// formatting, the English fallback, and unchanged behavior without a locale
// service. Each scenario drives the real slot component through a hooks shim.

const LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']
const LOCALE_NS = 'dsh-memory'
const UPDATED = Date.UTC(2026, 11, 20, 12, 0, 0)
const DATE_OPTIONS = { day: 'numeric', month: 'short', year: 'numeric' }
const DATE_TIME_OPTIONS = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }

let loadCount = 0

/** Load a fresh client module instance and return its loader spec. */
async function loadClient() {
  let captured = null
  globalThis.window = { __ModuleLoader__: { load(spec) { captured = spec } } }
  await import(new URL(`../client.js?locale-test=${loadCount++}`, import.meta.url).href)
  assert.ok(captured !== null, 'the client registers with the DSH module loader')
  return captured
}

/** Minimal React hooks shim with overridable top-level state. */
function createHarness() {
  let override = null
  let hookIndex = 0
  const React = {
    createElement(type, props, ...children) {
      if (typeof type === 'function') {
        const savedOverride = override
        const savedIndex = hookIndex
        override = null
        hookIndex = 0
        const rendered = type({ ...(props ?? {}), children })
        override = savedOverride
        hookIndex = savedIndex
        return rendered
      }
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      const index = hookIndex++
      if (override !== null && index < override.length && override[index] !== undefined) {
        return [override[index], () => {}]
      }
      return [typeof initial === 'function' ? initial() : initial, () => {}]
    },
    useEffect() {},
    useLayoutEffect() {},
    useRef(initial) { return { current: initial } },
    useCallback(fn) { return fn },
    useMemo(fn) { return fn() },
  }
  return {
    React,
    render(component, props, state) {
      override = state ?? null
      hookIndex = 0
      const tree = component(props)
      override = null
      hookIndex = 0
      return tree
    },
  }
}

function fill(template, params) {
  if (params === null || params === undefined) return template
  let out = template
  for (const [name, value] of Object.entries(params)) out = out.replaceAll(`{${name}}`, String(value))
  return out
}

function setNavigator(value) {
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true })
}

function collect(node, found = []) {
  if (Array.isArray(node)) {
    for (const child of node) collect(child, found)
  } else if (node !== null && typeof node === 'object') {
    found.push(node)
    collect(node.children, found)
  }
  return found
}

function expectedDate(tag, withTime = false) {
  return new Intl.DateTimeFormat(tag, withTime ? DATE_TIME_OPTIONS : DATE_OPTIONS).format(new Date(UPDATED))
}

function entryRecord(overrides = {}) {
  return {
    id: 'm-dddddddd',
    text: 'Keep the answer short.',
    kind: 'fact',
    scope: 'global',
    workspace: null,
    createdAt: UPDATED,
    updatedAt: UPDATED,
    source: { origin: 'ui' },
    ...overrides,
  }
}

/** State vector for the page: entries, limits, loading, loadError, and flags. */
function pageState(entries, changes = {}) {
  const values = new Array(11).fill(undefined)
  values[0] = entries
  values[1] = { maxEntriesPerScope: 30, maxTextChars: 400 }
  values[2] = false
  values[3] = null
  for (const [key, value] of Object.entries(changes)) values[Number(key)] = value
  return values
}

setNavigator({ language: 'en-GB', languages: ['en-GB'] })

const captured = await loadClient()
assert.equal(captured.id, '@thestreamcode/dsh-memory')

const harness = createHarness()
const plugin = captured.factory((name) => {
  assert.equal(name, 'react')
  return harness.React
})
assert.deepEqual(plugin.inject, ['slots', 'locale'])

let dictionaries = null
let activeLocale = 'en'

function t(key, params) {
  for (const tag of [activeLocale, 'en']) {
    const template = dictionaries[tag]?.[key]
    if (template !== undefined) return fill(template, params)
  }
  return key
}

const locale = {
  register(namespace, dicts) {
    assert.equal(namespace, LOCALE_NS)
    dictionaries = dicts
    return () => {}
  },
  bind(namespace) {
    assert.equal(namespace, LOCALE_NS)
    return t
  },
  getSnapshot() {
    return { active: activeLocale, locales: [], revision: 0 }
  },
}

const registered = []
let effectCalls = 0
plugin.apply({
  effect(fn) { effectCalls += 1; return fn() },
  locale,
  slots: {
    inject(slotName, callback) { callback() },
    register(options, component) {
      registered.push({ options, component })
      return () => {}
    },
  },
})

assert.equal(effectCalls, 1, 'the dictionaries register through one owned effect')
assert.equal(registered.length, 2)
assert.equal(registered[0].options.name, 'sidebar.panellist')
assert.equal(registered[0].options.id, 'memory')
assert.equal(registered[0].options.order, 26)
assert.equal(registered[0].options.label(), 'Memory')
assert.equal(registered[1].options.name, 'main')
assert.equal(registered[1].options.key, 'memory')
assert.equal(registered[1].options.locale, LOCALE_NS, 'the page slot declares the locale namespace')

// --- Dictionary parity -----------------------------------------------------

assert.deepEqual(Object.keys(dictionaries).sort(), [...LOCALES].sort())
const englishKeys = Object.keys(dictionaries.en)
assert.ok(englishKeys.length >= 60, `English dictionary has ${englishKeys.length} keys`)
for (const localeId of LOCALES) {
  const dictionary = dictionaries[localeId]
  assert.deepEqual(Object.keys(dictionary).sort(), [...englishKeys].sort(), `${localeId} key set`)
  for (const key of englishKeys) {
    const value = dictionary[key]
    assert.equal(typeof value, 'string', `${localeId} ${key} is a string`)
    assert.ok(value.trim().length > 0, `${localeId} ${key} is not empty`)
    assert.equal(/[\u200B\uFEFF]/.test(value), false, `${localeId} ${key} has no zero-width space or BOM`)
    const englishPlaceholders = [...dictionaries.en[key].matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
    const translatedPlaceholders = [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
    assert.deepEqual(translatedPlaceholders, englishPlaceholders, `${localeId} ${key} placeholders`)
  }
  if (localeId !== 'en') {
    assert.notEqual(dictionary.title, dictionaries.en.title, `${localeId} title is translated`)
  }
}

// Every dictionary key the page references exists in English, and therefore in
// every locale (parity above). Key literals are dotted; dotless keys such as
// `title` are reached through a literal `t('...')` call.
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const referenced = new Set()
for (const match of source.matchAll(/'([a-z][a-zA-Z]*(?:\.[a-zA-Z]+)+)'/g)) referenced.add(match[1])
for (const match of source.matchAll(/\bt\('([^']+)'/g)) referenced.add(match[1])
referenced.delete('sidebar.panellist')
assert.ok(referenced.size >= 60, `${referenced.size} dictionary keys are referenced`)
assert.deepEqual(
  [...referenced].filter((key) => typeof dictionaries.en[key] !== 'string'),
  [],
  'every referenced dictionary key exists in English',
)

// --- Locale copy -----------------------------------------------------------

activeLocale = 'ja'
assert.equal(registered[0].options.label(), 'メモリー')
activeLocale = 'de'
assert.equal(registered[0].options.label(), 'Gedächtnis')

const page = (state, props = { t }) => harness.render(registered[1].component, props, state)
const serializedPage = (state, props = { t }) => JSON.stringify(page(state, props))

assert.match(serializedPage(pageState([entryRecord()])), /Gedächtnis/)
assert.match(serializedPage(pageState([])), /Noch nichts gemerkt\./)
assert.match(serializedPage(pageState([])), /Eine Notiz hinzufügen/)
assert.match(serializedPage(pageState([entryRecord()], { 4: true })), /Neue Notiz/)
assert.match(serializedPage(pageState([entryRecord()], { 6: 'm-dddddddd' })), /Diese Notiz löschen\?/)

activeLocale = 'zh'
const chinese = serializedPage(pageState([entryRecord()]))
assert.match(chinese, /记忆/)
assert.match(chinese, /添加笔记/)
activeLocale = 'en'

// --- Date formatting -------------------------------------------------------

function updatedLabels(state) {
  return collect(page(state))
    .filter((node) => node.type === 'span' && typeof node.props.title === 'string' && node.children.length === 1)
    .map((node) => node.children[0])
}

/** Render the page and return the "Updated <date>" label of the single note. */
function renderedDate(changes = {}) {
  const labels = updatedLabels(pageState([entryRecord(changes)], { }))
  assert.equal(labels.length, 1, 'exactly one updated label is rendered')
  return labels[0]
}

// The DSH locale wins over the browser locale.
activeLocale = 'de'
setNavigator({ language: 'it-IT', languages: ['it-IT'] })
assert.equal(renderedDate(), t('note.updated', { date: expectedDate('de') }))
assert.equal(renderedDate().includes(expectedDate('it-IT')), false, 'the browser locale does not win')

// Chinese formats with Chinese month and day markers.
activeLocale = 'zh'
assert.equal(renderedDate(), t('note.updated', { date: expectedDate('zh') }))
assert.match(renderedDate(), /2026年12月/)

// Without an active DSH locale the browser locale is used.
activeLocale = ''
assert.equal(renderedDate(), t('note.updated', { date: expectedDate('it-IT') }))

// Without a usable browser tag the formatter falls back to English.
setNavigator({ language: '!!', languages: ['!!'] })
assert.equal(renderedDate(), t('note.updated', { date: expectedDate('en') }))

// No navigator at all: same English fallback, no crash.
setNavigator(undefined)
assert.equal(renderedDate(), t('note.updated', { date: expectedDate('en') }))

// A malformed timestamp still renders the localized unknown-date copy.
activeLocale = 'de'
assert.match(renderedDate({ updatedAt: Number.MAX_VALUE }), /Unbekanntes Datum/)
assert.match(serializedPage(pageState([entryRecord({ updatedAt: Number.MAX_VALUE })])), /Unbekanntes Datum/)
activeLocale = 'en'
assert.match(renderedDate({ updatedAt: Number.MAX_VALUE }), /^Updated Unknown date$/)

// The browser time zone is kept: compare against Intl with no zone override.
setNavigator({ language: 'en-GB', languages: ['en-GB'] })
assert.equal(renderedDate(), t('note.updated', { date: expectedDate('en') }))
assert.equal(
  collect(page(pageState([entryRecord()])))
    .filter((node) => node.type === 'span' && typeof node.props.title === 'string')[0]
    .props.title,
  t('note.updated.title', { date: new Intl.DateTimeFormat('en', DATE_TIME_OPTIONS).format(new Date(UPDATED)) }),
)

// --- Error copy ------------------------------------------------------------

activeLocale = 'de'
const notFound = serializedPage(pageState([], { 3: { code: 'not-found' } }))
assert.match(notFound, /Diese Notiz existiert nicht mehr\. Laden Sie die Seite neu\./)
const unknownCode = serializedPage(pageState([], { 3: { code: 'mystery', message: 'Server said no.' } }))
assert.match(unknownCode, /Server said no\./)
const messageOnly = serializedPage(pageState([], { 3: { message: 'Memory is temporarily unavailable.' } }))
assert.match(messageOnly, /Memory is temporarily unavailable\./)
const noDetail = serializedPage(pageState([], { 3: {} }))
assert.match(noDetail, /Die Gedächtnisseite konnte ihre Notizen nicht laden\./)
const httpFailure = serializedPage(pageState([], { 3: { code: 'http', params: { status: 503 } } }))
assert.match(httpFailure, /HTTP 503/)
activeLocale = 'en'

// --- English fallback when the translator seat is absent --------------------

activeLocale = 'de'
setNavigator({ language: 'it-IT', languages: ['it-IT'] })
const withoutSeat = page(pageState([entryRecord()]), {})
const withoutSeatText = JSON.stringify(withoutSeat)
assert.match(withoutSeatText, /Nothing remembered yet\.|Keep the answer short\./)
assert.match(withoutSeatText, /Filter notes/)
assert.match(withoutSeatText, /"aria-label":"Memory"/)
assert.equal(withoutSeatText.includes('Gedächtnis'), false, 'no stale translated copy leaks into the fallback')
activeLocale = 'en'

// --- Unchanged behavior when the locale service is absent -------------------

setNavigator({ language: 'it-IT', languages: ['it-IT'] })
const bareCaptured = await loadClient()
const bareHarness = createHarness()
const barePlugin = bareCaptured.factory(() => bareHarness.React)
const bareRegistered = []
let bareEffects = 0
barePlugin.apply({
  effect(fn) { bareEffects += 1; return fn() },
  slots: {
    inject(slotName, callback) { callback() },
    register(options, component) {
      bareRegistered.push({ options, component })
      return () => {}
    },
  },
})
assert.equal(bareEffects, 0, 'no locale effect is installed without the service')
assert.equal(bareRegistered.length, 2)
assert.equal(Object.hasOwn(bareRegistered[1].options, 'locale'), false, 'the page does not declare a locale namespace')
assert.equal(bareRegistered[0].options.label(), 'Memory')
assert.equal(bareRegistered[0].options.id, 'memory')
assert.equal(bareRegistered[0].options.order, 26)

const barePage = (state, props = {}) => bareHarness.render(bareRegistered[1].component, props, state)
const bareJson = JSON.stringify(barePage(pageState([])))
assert.match(bareJson, /Nothing remembered yet\./)
assert.match(bareJson, /Add a note/)
assert.match(bareJson, /0 notes/)
assert.match(JSON.stringify(barePage(pageState([entryRecord()]))), /Keep the answer short\./)

const bareLabels = collect(barePage(pageState([entryRecord()])))
  .filter((node) => node.type === 'span' && typeof node.props.title === 'string')
  .map((node) => node.children[0])
assert.deepEqual(bareLabels, [`Updated ${expectedDate('it-IT')}`], 'the browser locale still formats dates')

console.log('memory client locale test: all assertions passed')
