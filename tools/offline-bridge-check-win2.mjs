import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(process.argv[2])
const candidate = resolve(process.argv[3])
const require = createRequire(resolve(root, 'package.json'))
require('tsx/cjs')
const { PluginStatusBarState } = require(resolve(root, 'src/main/plugins/status-bar/plugin-status-bar-state.ts'))
const { ACCOUNT_SUBSCRIPTION_METHOD } = require(resolve(root, 'src/main/runtime/rpc/methods/accounts/account-subscription-method.ts'))
const { ACCOUNT_METHODS } = require(resolve(root, 'src/main/runtime/rpc/methods/accounts/accounts.ts'))
const { setPluginServiceForRpc } = require(resolve(root, 'src/main/runtime/rpc/methods/plugins/plugin-rpc-slots.ts'))
const listAccounts = ACCOUNT_METHODS.find(method => method.name === 'accounts.list')
const { pluginStatusBarItemPatchSchema } = require(resolve(root, 'src/shared/plugins/contributions/plugin-status-bar-item-contribution.ts'))
const { balancePluginKey } = require(resolve(root, 'src/shared/plugins/contributions/plugin-balance-mobile-reading.ts'))
const Module = require('node:module')
const load = Module._load
let selectHomeUsageSections, decodeAccountsSnapshot
try {
  Module._load = function (request, ...args) {
    if (request.endsWith('/mobile-i18n')) return { translate: (_key, fallback) => fallback }
    if (request === 'expo-crypto') return { randomUUID }
    return load.call(this, request, ...args)
  }
  ;({ selectHomeUsageSections } = require(resolve(root, 'mobile/src/home/tabs/home-usage-cards.ts')))
  ;({ decodeAccountsSnapshot } = require(resolve(root, 'mobile/src/accounts/accounts-snapshot.ts')))
} finally {
  Module._load = load
}
const { sub2apiScript } = await import(pathToFileURL(resolve(candidate, 'src/protocol.ts')))
const { default: activate, deactivate } = await import(pathToFileURL(resolve(candidate, 'src/worker.ts')))
const statusBar = new PluginStatusBarState()
const first = { id: randomUUID(), slot: 1, name: '余额验证', provider: 'gateway', baseUrl: 'https://gateway.test', refreshMinutes: 0 }
const second = { id: randomUUID(), slot: 2, name: '周用量验证', provider: 'script', baseUrl: 'https://weekly.test', script: sub2apiScript, refreshMinutes: 0 }
const credentials = new Map([first, second].map(a => [a.id, JSON.stringify({ baseUrl: a.baseUrl, key: 'offline-fixture-only' })]))
const commands = new Map()
const panels = new Map()
const fetched = []
const cleanup = new Map()
const baseSnapshot = {
  claude: { accounts: [], activeAccountId: null }, codex: { accounts: [], activeAccountId: null },
  rateLimits: { claude: null, codex: null, inactiveClaudeAccounts: [], inactiveCodexAccounts: [] }
}
const fakeRuntime = {
  onAccountsChanged: () => () => {},
  getAccountsStreamSnapshot: async () => baseSnapshot,
  refreshAccountsForMobileSubscriber: async () => {},
  getAccountsSnapshot: async () => baseSnapshot,
  refreshAccountsForMobile: async () => {},
  registerSubscriptionCleanup: (id, callback) => cleanup.set(id, callback),
  cleanupSubscription: (id) => {
    const callback = cleanup.get(id)
    cleanup.delete(id)
    callback?.()
  }
}
const device = new AbortController()
const desktop = new AbortController()
const reports = []
const desktopReports = []
const subscribe = (kind, signal, reports) => ACCOUNT_SUBSCRIPTION_METHOD.handler(undefined, {
  runtime: fakeRuntime, signal, callerScope: { kind }
}, frame => reports.push(frame))
const mobileSubscription = subscribe('mobile', device.signal, reports)
const desktopSubscription = subscribe('host-admin', desktop.signal, desktopReports)
const current = () => reports.at(-1).snapshot
const cards = () => selectHomeUsageSections(decodeAccountsSnapshot(current())).find(section => section.provider === 'claude')?.cards.filter(card => card.accountId?.startsWith('orca-balance:')) ?? []
const gateway = () => cards().find(x => x.accountId === `orca-balance:${first.id}`)
const weekly = () => cards().find(x => x.accountId === `orca-balance:${second.id}`)
let wallet = 0
let week = { weekly_usage_usd: 0, weekly_limit_usd: 0 }
let networkFailure = false
let hardFailure = false
const originalFetch = globalThis.fetch
const priorEnv = process.env.ORCA_BALANCE_MOBILE_BRIDGE
process.env.ORCA_BALANCE_MOBILE_BRIDGE = '1'
try {
  globalThis.fetch = async (url) => {
    fetched.push(String(url))
    if (String(url).includes('gateway.test')) {
      if (networkFailure) throw Error('offline fixture network error')
      if (hardFailure) return new Response(null, { status: 401 })
      return Response.json({ remaining: wallet, unit: 'CNY' })
    }
    return Response.json({ subscription: week })
  }
  await activate({
    storage: { get: async () => [first, second], set: async () => {} },
    secrets: { get: async id => credentials.get(id), delete: async id => credentials.delete(id) },
    commands: { register: (id, fn) => commands.set(id, fn) },
    panels: { handle: (id, fn) => panels.set(id, fn), post: () => {} },
    host: { call: async (method, { id, ...values }) => {
      assert.equal(method, 'statusBar.update')
      statusBar.update(balancePluginKey, 'candidate', id, pluginStatusBarItemPatchSchema.parse(values))
    } }
  })
  assert.deepEqual(reports[0], { type: 'ready', subscriptionId: reports[0].subscriptionId, snapshot: baseSnapshot })
  assert.equal(desktopReports[0].snapshot, baseSnapshot)
  assert.equal(cards().length, 2)
  assert.ok(cards().every(row => row.email === '待刷新' && !row.limits))
  assert.equal(fetched.length, 0)
  await Promise.all([commands.get('refresh.1')(), commands.get('refresh.2')()])
  assert.equal(gateway().email, '0 CNY')
  assert.equal(weekly().email, '周 $0.00 / $0.00')
  assert.equal(weekly().limits, null)
  assert.equal(fetched.length, 2)
  assert.match(statusBar.snapshot()[balancePluginKey]['balance-1'].text, /0 CNY/)
  assert.equal(statusBar.snapshot()[balancePluginKey]['balance-1'].balanceMobile, undefined)
  wallet = 18.5
  week = { weekly_usage_usd: 0, weekly_limit_usd: 100 }
  setPluginServiceForRpc({ invokeCommand: async (key, id) => {
    assert.equal(key, balancePluginKey)
    await commands.get(id)()
  } })
  await listAccounts.handler(listAccounts.params.parse({}), { runtime: fakeRuntime, callerScope: { kind: 'mobile' } })
  await listAccounts.handler(listAccounts.params.parse({ refreshUsage: true }), { runtime: fakeRuntime, callerScope: { kind: 'host-admin' } })
  assert.equal(fetched.length, 2)
  await listAccounts.handler(listAccounts.params.parse({ refreshUsage: true }), {
    runtime: fakeRuntime, callerScope: { kind: 'mobile' }
  })
  assert.equal(gateway().email, '18.5 CNY')
  assert.equal(weekly().email, '周 $0.00 / $100.00')
  assert.equal(weekly().limits?.weekly?.usedPercent, 0)
  week = { weekly_usage_usd: 4.123456, weekly_limit_usd: 50 }
  await commands.get('refresh.2')()
  assert.equal(weekly().email, '周 $4.12 / $50.00')
  assert.equal(weekly().limits?.weekly?.usedPercent, (4.123456 / 50) * 100)
  assert.equal(fetched.length, 5)
  networkFailure = true
  week = { weekly_usage_usd: 3 }
  await Promise.all([commands.get('refresh.1')(), commands.get('refresh.2')()])
  assert.equal(gateway().email, '刷新失败，显示上次读数 · 18.5 CNY')
  assert.equal(weekly().email, '周 已用 $3.00')
  assert.equal(weekly().limits, null)
  networkFailure = false
  hardFailure = true
  week = {}
  await Promise.all([commands.get('refresh.1')(), commands.get('refresh.2')()])
  assert.equal(gateway().email, '刷新失败')
  assert.equal(weekly().email, '刷新失败')
  assert.equal(weekly().limits, null)
  await panels.get('accounts.remove')({ id: first.id })
  assert.deepEqual(cards().map(x => x.accountId), [`orca-balance:${second.id}`])
  const before = desktopReports.length
  statusBar.update('local.unrelated-plugin', 'other', 'balance-1', { balanceMobile: { id: first.id, label: 'other', status: 'ok' } })
  assert.deepEqual(cards().map(x => x.accountId), [`orca-balance:${second.id}`])
  assert.equal(desktopReports.length, before)
  statusBar.prune(() => null)
  assert.deepEqual(cards(), [])
  assert.doesNotMatch(JSON.stringify(reports), /offline-fixture-only|https:\/\//)
} finally {
  device.abort()
  desktop.abort()
  await Promise.all([mobileSubscription, desktopSubscription])
  assert.equal(cleanup.size, 0)
  deactivate()
  globalThis.fetch = originalFetch
  setPluginServiceForRpc(null)
  if (priorEnv === undefined) delete process.env.ORCA_BALANCE_MOBILE_BRIDGE
  else process.env.ORCA_BALANCE_MOBILE_BRIDGE = priorEnv
}
console.log('PASS: same worker refresh, mobile stream, zero and missing values, failures, account isolation, authorization scope, cleanup')
