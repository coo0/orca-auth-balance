import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

assert.equal(process.argv.length, 4, 'usage: node rollback-balance-plugin.mjs <Orca source> <isolated profile plugins directory>')
const source = resolve(process.argv[2])
const pluginsDir = resolve(process.argv[3])
const require = createRequire(join(source, 'package.json'))
require('tsx/cjs')
const { readPluginLockfile, rollbackInstalledPlugin } = require(join(source, 'src/main/plugins/installation/plugin-install.ts'))
const { findPluginRollbackCandidate } = require(join(source, 'src/main/plugins/installation/plugin-rollback-candidate.ts'))
const pluginKey = 'coo0.pi-powerline-footer-balance'
const before = '53f104be16388f596f6952a6725242799be8e0ae303b8a1bbe962076f0b7b3d5'
const candidate = '0230f544df4813b6a2ee5e962b6dc63b193280004f3b70b7e2cb39623ada1d89'
const entry = (await readPluginLockfile(pluginsDir)).plugins[pluginKey]
if (entry?.contentHash === before) {
  console.log(JSON.stringify({ pluginKey, version: '0.2.1', contentHash: before }))
} else {
  assert.equal(entry?.contentHash, candidate, 'Unexpected current Balance plugin content hash.')
  const prior = await findPluginRollbackCandidate(join(pluginsDir, pluginKey))
  assert.ok(prior.ok, prior.error)
  assert.equal(prior.contentHash, before, 'Unexpected retained Balance rollback content hash.')
  const result = await rollbackInstalledPlugin({ pluginsDir, pluginKey, hostVersion: '1.4.287' })
  assert.ok(result.ok, result.error)
  assert.equal(result.contentHash, before)
  console.log(JSON.stringify({ pluginKey, version: result.version, contentHash: result.contentHash }))
}
