import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, normalize, resolve } from 'node:path'
import { Readable } from 'node:stream'

const [sourceArg, resourcesArg, outputArg, build = '1.4.287-balance.win.1'] = process.argv.slice(2)
assert.ok(sourceArg && resourcesArg && outputArg, 'usage: node build-windows-candidate.mjs <Orca source> <baseline resources> <new output directory> [build]')
const [source, resources, output] = [sourceArg, resourcesArg, outputArg].map(path => resolve(path))
const require = createRequire(join(source, 'package.json'))
const asar = require('@electron/asar')
const { Pickle } = require('@electron/asar/lib/pickle')
const { getFileIntegrity } = require('@electron/asar/lib/integrity')
const originalAsar = join(resources, 'app.asar')
const payload = join(output, 'payload')
const sha = buffer => createHash('sha256').update(buffer).digest('hex')
const original = await readFile(originalAsar)
const baselineHashes = {
  '1.4.287-balance.win.1': '2c26d3a9251e0da17339d3aacb89398a0277dc2b28bdee6ef149d96472c10803',
  '1.4.287-balance.win.2': '7fd089f99c44ad508c11ec489e6da65b9632e0489c2803ca535b7a8bd9e9d334'
}
const baselineHash = baselineHashes[build]
assert.ok(baselineHash, `unsupported candidate build: ${build}`)
assert.equal(sha(original), baselineHash)
const { header, headerSize } = asar.getRawHeader(originalAsar)
const originalData = original.subarray(8 + headerSize)
const additions = []
const looseDelta = []
let offset = originalData.length
await mkdir(output)
await mkdir(payload)

async function overlay(dir, files) {
  for (const item of await readdir(join(source, dir), { withFileTypes: true })) {
    const path = `${dir}/${item.name}`
    if (item.isDirectory()) {
      files[item.name] ??= { files: {} }
      await overlay(path, files[item.name].files)
      continue
    }
    if (!item.isFile() || !item.name.endsWith('.js')) continue

    const prior = files[item.name]
    const unpacked = prior?.unpacked ?? /^out\/main\/chunks\/node-/.test(path)
    const bytes = await readFile(join(source, path))
    const after = sha(bytes)
    let before = null
    if (prior) {
      try {
        before = sha(asar.extractFile(originalAsar, normalize(path)))
      } catch (error) {
        if (!unpacked || error.code !== 'ENOENT') throw error
      }
    }
    if (before === after) continue

    const integrity = await getFileIntegrity(Readable.from([bytes]))
    if (unpacked) {
      files[item.name] = { size: bytes.length, unpacked: true, integrity }
      const loosePath = `app.asar.unpacked/${path}`
      await mkdir(dirname(join(payload, loosePath)), { recursive: true })
      await writeFile(join(payload, loosePath), bytes)
      looseDelta.push({ path: loosePath, before, after })
    } else {
      files[item.name] = { size: bytes.length, offset: String(offset), integrity }
      if (prior?.executable) files[item.name].executable = true
      offset += bytes.length
      additions.push(bytes)
    }
  }
}

// Preserve the baseline archive's data bytes and unpacked entries, and append the rebuilt desktop JS.
await overlay('out/main', header.files.out.files.main.files)
const headerPickle = Pickle.createEmpty()
headerPickle.writeString(JSON.stringify(header))
const encodedHeader = headerPickle.toBuffer()
const sizePickle = Pickle.createEmpty()
sizePickle.writeUInt32(encodedHeader.length)
const candidateAsar = join(payload, 'app.asar')
const candidate = Buffer.concat([sizePickle.toBuffer(), encodedHeader, originalData, ...additions])
await writeFile(candidateAsar, candidate)
for (const critical of ['out/main/index.js', 'out/main/main-runtime.js', 'out/main/plugin-host-entry.js']) {
  const entry = asar.statFile(candidateAsar, normalize(critical))
  const unchangedLoose = entry.unpacked && !looseDelta.some(({ path }) => path === `app.asar.unpacked/${critical}`)
  const bytes = asar.extractFile(unchangedLoose ? originalAsar : candidateAsar, normalize(critical))
  assert.equal(sha(bytes), sha(await readFile(join(source, critical))), critical)
}
for (const path of ['out/package.json', 'out/preload/index.js']) {
  const find = archive => asar.statFile(archive, normalize(path))
  assert.deepEqual(find(candidateAsar), find(originalAsar), path)
}
const candidateHash = sha(candidate)
await writeFile(join(output, 'files.json'), JSON.stringify({
  build,
  target: 'Orca 1.4.287 Windows x64',
  executableSha256: '1d99b80662c315fe7c23c8fbc1e748fa86d7ef5e803a7e3b89575e8b2d3b8104',
  files: [...looseDelta, { path: 'app.asar', before: baselineHash, after: candidateHash }]
}, null, 2) + '\n')
console.log(JSON.stringify({ baselineHash, candidateHash, looseDelta: looseDelta.length }))
