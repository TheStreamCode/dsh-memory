import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n')
const pkg = JSON.parse(read('package.json'))
const REPO = 'TheStreamCode/dsh-memory'

assert.equal(pkg.name, '@thestreamcode/dsh-memory')
assert.match(pkg.version, /^\d+\.\d+\.\d+$/)
assert.equal(pkg.type, 'module')
assert.equal(pkg.license, 'MIT')
assert.notEqual(pkg.private, true, 'publishable package')
assert.equal(pkg.engines?.dsh, '^0.4.0-rc.1')
assert.equal(pkg.engines?.node, '>=24')
assert.equal(pkg.publishConfig?.access, 'public')
assert.equal(pkg.repository?.url, `git+https://github.com/${REPO}.git`)
assert.equal(pkg.bugs?.url, `https://github.com/${REPO}/issues`)
assert.equal(pkg.homepage, `https://github.com/${REPO}#readme`)
assert.equal(pkg.scripts?.test, 'node --test')
assert.equal(pkg.scripts?.check, 'node scripts/check.mjs')
assert.equal(pkg.scripts?.validate, 'node scripts/check.mjs && node --test')
assert.equal('dependencies' in pkg, false, 'no runtime dependencies')
assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
assert.equal(pkg.dsh?.client?.platform, 'web')
assert.equal(pkg.dsh?.client?.immediately, undefined, 'client bundle is not stage-one prefetched')
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-renderer'))
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-layout'))
assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-sidebar'))

for (const [subpath, target] of Object.entries(pkg.exports)) {
  if (subpath.includes('*')) {
    const dir = path.dirname(target)
    assert.ok(existsSync(path.join(ROOT, dir)), `export directory ${dir}`)
    assert.ok(readdirSync(path.join(ROOT, dir)).some((name) => name.endsWith('.json')), `export files in ${dir}`)
  } else {
    assert.ok(existsSync(path.join(ROOT, target)), `export ${subpath} -> ${target}`)
  }
}

const requiredFiles = [
  'index.js', 'client.js', 'lib/store.js', 'lib/tool.js', 'cordis.patch.yml', 'icon.svg', 'locale/en.json',
  'README.md', 'LICENSE', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md',
  'CODE_OF_CONDUCT.md', 'SUPPORT.md', 'AGENTS.md', 'TRADEMARKS.md', '.editorconfig',
  'scripts/check.mjs', 'tests/client.test.mjs', 'tests/locale.test.mjs', 'tests/host.test.mjs', 'tests/store.test.mjs',
  '.github/CODEOWNERS', '.github/FUNDING.yml',
  '.github/workflows/ci.yml', '.github/workflows/publish.yml', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/feature_request.yml', '.github/PULL_REQUEST_TEMPLATE.md',
]
for (const file of requiredFiles) assert.ok(existsSync(path.join(ROOT, file)), `required file ${file}`)
assert.ok(pkg.files.includes('.github'), 'npm tarball includes the check fixtures under .github')
for (const entry of pkg.files) {
  if (entry.includes('*')) {
    const dir = path.dirname(entry)
    assert.ok(existsSync(path.join(ROOT, dir)), `packaged directory ${dir}`)
    assert.ok(readdirSync(path.join(ROOT, dir)).length > 0, `packaged directory ${dir} is not empty`)
  } else {
    assert.ok(existsSync(path.join(ROOT, entry)), `packaged entry ${entry}`)
  }
}

for (const file of ['index.js', 'client.js', 'lib/store.js', 'lib/tool.js', 'scripts/check.mjs',
  ...readdirSync(path.join(ROOT, 'tests')).map((name) => `tests/${name}`)]) {
  const check = spawnSync(process.execPath, ['--check', path.join(ROOT, file)], { encoding: 'utf8' })
  assert.equal(check.status, 0, `${file} syntax: ${check.stderr}`)
}

const storeModule = await import(pathToFileURL(path.join(ROOT, 'lib/store.js')).href)
assert.equal(storeModule.DEFAULT_MAX_ENTRIES, 30)
assert.equal(storeModule.DEFAULT_MAX_TEXT_CHARS, 400)
assert.equal(storeModule.DEFAULT_MAX_INJECTED_CHARS, 1500)

const patch = read('cordis.patch.yml')
assert.match(patch, /^- insert:\s*$/m)
assert.match(patch, /^\s+- id: dsh-memory\s*$/m)
assert.match(patch, /^\s+name: '@thestreamcode\/dsh-memory'\s*$/m)
assert.match(patch, /^\s+maxEntriesPerScope: 30\s*$/m)
assert.match(patch, /^\s+maxInjectedChars: 1500\s*$/m)

const toolSource = read('lib/tool.js')
assert.ok(toolSource.includes('sparingly'), 'tool instructions ask for selective saving')
assert.ok(toolSource.includes('least recently updated note is overwritten'), 'tool explains freshness policy')
assert.ok(toolSource.includes('Replaced older memory'), 'tool reports replaced notes')
assert.ok(read('README.md').includes('Freshness governs what stays'))

const client = read('client.js')
assert.equal((client.match(/window\.__ModuleLoader__\.load\(/g) ?? []).length, 1)
assert.ok(client.includes("id: '@thestreamcode/dsh-memory'"))
assert.ok(client.includes("name: 'sidebar.panellist'"))
assert.ok(client.includes("name: 'main'"))
assert.ok(!/from ['"]@deepseek-ai\//.test(client), 'no direct Harness package imports')

// Interface localization: one namespace, eight dictionaries, a declared slot locale.
assert.ok(client.includes("const LOCALE_NS = 'dsh-memory'"))
assert.ok(client.includes("inject: ['slots', 'locale']"))
assert.ok(client.includes('locale.register(LOCALE_NS, MESSAGES)'))
assert.ok(client.includes('locale: LOCALE_NS'))
for (const id of ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']) {
  assert.match(client, new RegExp(`^      ${id}: Object\\.freeze\\(\\{$`, 'm'), `client dictionary ${id}`)
}

const locale = JSON.parse(read('locale/en.json')).meta
assert.equal(locale.title, 'Memory')
assert.ok(locale.description.length > 40, 'plugin display description is present')

const readme = read('README.md')
assert.match(readme, /^\[!\[CI\]\(https:\/\/github\.com\/TheStreamCode\/dsh-memory\/actions\/workflows\/ci\.yml\/badge\.svg\?branch=main\)\]\(https:\/\/github\.com\/TheStreamCode\/dsh-memory\/actions\/workflows\/ci\.yml\)$/m)
assert.match(readme, /^\[!\[License: MIT\]\(https:\/\/img\.shields\.io\/badge\/license-MIT-4d6bfe\.svg\)\]\(LICENSE\)$/m)
for (const link of ['CONTRIBUTING.md', 'CHANGELOG.md', 'SECURITY.md']) assert.ok(readme.includes(link), `README links ${link}`)
assert.match(readme, /unofficial community plugin/i)
assert.ok(readme.includes('### Interface language'), 'README documents interface localization')
assert.match(readme, /English, Chinese, Japanese, Spanish, French, German, Russian and Portuguese/)
for (const heading of ['Install', 'Quick start', 'Features', 'Requirements and compatibility', 'Configuration', 'Privacy and security', 'Troubleshooting', 'Development', 'Support', 'Contributing', 'License']) {
  assert.ok(readme.includes(`## ${heading}`), `README section: ${heading}`)
}
assert.ok(readme.includes('docs/REFERENCE.md'), 'README links the detailed reference')
assert.ok(readme.includes('Maintained by Michael Gasperini (Mikesoft).'), 'README maintainer footer')
const readmeWords = readme.replace(/```[\s\S]*?```/g, ' ').split(/\s+/).filter(Boolean).length
assert.ok(readmeWords <= 1200, `README length ${readmeWords} words within 1200-word plugin limit`)
assert.equal(read('.github/CODEOWNERS').trim(), '* @TheStreamCode')
assert.match(read('.editorconfig'), /^root = true$/m)
assert.match(read('.editorconfig'), /^indent_style = space$/m)
for (const file of ['CODE_OF_CONDUCT.md', 'SUPPORT.md', 'AGENTS.md', 'TRADEMARKS.md']) assert.ok(read(file).trim().length > 0, `${file} is not empty`)

const workflow = read('.github/workflows/ci.yml')
assert.match(workflow, /permissions:\s*\n\s+contents: read/)
assert.match(workflow, /node scripts\/check\.mjs/)
assert.match(workflow, /node --test/)

const license = read('LICENSE')
assert.match(license, /^MIT License\n\nCopyright \(c\) 2026 Michael Gasperini \(Mikesoft\)\n/)

console.log(`Manifest OK: ${pkg.name}@${pkg.version}, DSH ${pkg.engines.dsh}`)
console.log(`Checked ${requiredFiles.length} required files and ${pkg.files.length} package entries.`)
