import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

assert.equal(process.argv.length, 6, 'usage: node offline-plugin-install.mjs <Orca source> <v0.2.1 release tree> <v0.2.2 candidate tree> <rollback script>')
const [source, released, candidate, rollback] = process.argv.slice(2).map(path => resolve(path))
const require = createRequire(join(source, 'package.json'))
require('tsx/cjs')
const { installPluginFromLocalPath, readPluginLockfile } = require(join(source, 'src/main/plugins/installation/plugin-install.ts'))
const { installStagedPluginTree } = require(join(source, 'src/main/plugins/installation/plugin-install-staging.ts'))
const root = await mkdtemp(join(tmpdir(), 'orca-balance-offline-'))
const pluginKey = 'coo0.pi-powerline-footer-balance'
const oldHash = '53f104be16388f596f6952a6725242799be8e0ae303b8a1bbe962076f0b7b3d5'
const shared = { pluginsDir: join(root, 'plugins'), hostVersion: '1.4.287' }
const configuration = join(root, 'plugins-data', pluginKey, 'fixture.json')
const entry = async () => (await readPluginLockfile(shared.pluginsDir)).plugins[pluginKey]
try {
  const original = await installStagedPluginTree({
    ...shared,
    stagingDir: released,
    source: { kind: 'git', url: 'https://github.com/coo0/orca-balance', ref: 'v0.2.1' },
    resolvedCommit: 'db3ec77b70911a798690f95530b28e08852f6583',
    identity: { publisher: 'coo0' }
  })
  assert.ok(original.ok, original.error)
  assert.equal((await entry()).contentHash, oldHash)
  await mkdir(join(configuration, '..'), { recursive: true })
  await writeFile(configuration, '{"fixture":true}\n')
  const updated = await installPluginFromLocalPath({ ...shared, sourcePath: candidate })
  assert.ok(updated.ok, updated.error)
  assert.equal((await entry()).source.kind, 'local-path')
  assert.equal((await entry()).version, '0.2.2')
  const contentHash = (await entry()).contentHash
  assert.notEqual(contentHash, oldHash)
  assert.equal(await readFile(configuration, 'utf8'), '{"fixture":true}\n')
  const restored = JSON.parse(execFileSync(process.execPath, [rollback, source, shared.pluginsDir], { encoding: 'utf8' }))
  assert.equal(restored.pluginKey, pluginKey)
  assert.equal(restored.version, '0.2.1')
  assert.equal((await entry()).contentHash, oldHash)
  assert.equal((await entry()).source.kind, 'git')
  assert.equal(await readFile(configuration, 'utf8'), '{"fixture":true}\n')
  console.log(JSON.stringify({ pluginKey, contentHash, restored: oldHash, configuration: 'byte-identical' }))
} finally {
  await rm(root, { force: true, recursive: true })
}
