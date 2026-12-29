// Run after build-desktop.mjs. Use local CLI fixtures unless explicitly opted in.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFileSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs'
import { PNG } from 'pngjs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocketServer } from 'ws'

test('desktop icon has transparent corners at every Windows size', () => {
  const dir = new URL('../../.generated/desktop-bridge/DSH-SOLO/', import.meta.url)
  function verify(bytes) {
    const { width, height, data } = PNG.sync.read(bytes)
    assert.equal(width, height)
    for (const x of [0, width - 1]) for (const y of [0, height - 1]) {
      assert.equal(data[(y * width + x) * 4 + 3], 0)
    }
    assert.equal(data[(width * height / 2 + width / 2) * 4 + 3], 255)
  }
  verify(readFileSync(new URL('Workstation.png', dir)))
  const ico = readFileSync(new URL('Workstation.ico', dir))
  const count = ico.readUInt16LE(4)
  assert.ok(count > 0)
  for (let i = 0; i < count; i++) {
    const entry = 6 + 16 * i
    const offset = ico.readUInt32LE(entry + 12)
    verify(ico.subarray(offset, offset + ico.readUInt32LE(entry + 8)))
  }
})

test('desktop control: two independent QR codes, reset, stop and resume', async t => {
  const real = process.env.DSH_TEST_DESKTOP === '1'
  const root = mkdtempSync(join(tmpdir(), 'dsh-controls-'))
  const project = join(root, 'sample')
  mkdirSync(project)
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  const workers = []
  t.after(async () => {
    for (const p of workers) {
      if (p.exitCode === null) {
        p.stdin.end()
        await once(p, 'exit')
      }
    }
    for (const c of server.clients) c.terminate()
    server.close()
    function removeFixture(path) {
      for (const f of readdirSync(path, { withFileTypes: true })) {
        const target = join(path, f.name)
        if (f.isDirectory()) removeFixture(target)
        else unlinkSync(target)
      }
      rmdirSync(path)
    }
    removeFixture(root)
  })
  await once(server, 'listening')
  server.on('connection', ws => ws.once('message', raw => {
    assert.equal(JSON.parse(raw).type, 'hello.agent')
    ws.send(JSON.stringify({ v: 1, type: 'hello.ok', payload: { role: 'agent', e2ee: 1 } }))
  }))
  const relayUrlIntl = 'ws://127.0.0.1:' + server.address().port
  writeFileSync(join(root, 'nodes.json'), JSON.stringify({ relayUrlIntl }))
  copyFileSync(new URL('../../.generated/desktop-bridge/DSH-SOLO/control.cjs', import.meta.url), join(root, 'control.cjs'))
  const env = { ...process.env, USERPROFILE: root, HOME: root, DSH_HOME:join(root,'.dsh') }
  if (real) {
    env.CODEX_HOME = process.env.CODEX_HOME || join(homedir(), '.codex')
    env.DSH_AGY_PROFILE = process.env.DSH_AGY_PROFILE || join(homedir(), '.gemini')
  } else {
    env.CODEX_BIN = env.AGY_BIN = process.execPath
    delete env.DSH_AGY_PROFILE
    writeFileSync(join(root, 'models'), "console.log('mock\\tMock Model')")
    for (const folder of [project, root]) for (const cmd of ['app-server', 'acp', 'login']) {
      writeFileSync(join(folder, cmd), [
        "if (process.argv[2] === 'status') process.exit(0)",
        "if (process.argv.includes('--login')) {",
        " console.log('https://accounts.google.com.example.invalid/login')",
        " console.log('https://accounts.google.com/o/oauth2/auth?test=1')",
        " process.stdin.once('data', d => process.exit(d.toString().trim()==='fixture' ? 0 : 1))",
        "} else require('node:readline').createInterface({input:process.stdin}).on('line',line=>{",
        " const {id}=JSON.parse(line); if(id!=null) console.log(JSON.stringify({id,result:{userAgent:'mock',protocolVersion:1,sessions:[],data:[]}}))",
        "})",
      ].join('\n'))
    }
  }
  async function until(predicate) {
    for (let i = 0; i < (real || process.env.DSH_TEST_HARNESS_EXE ? 1200 : 120); i++) {
      if (predicate()) return
      await wait(50)
    }
    throw Error('Desktop worker timed out')
  }
  function card(engine) {
    const p = spawn(process.execPath, [join(root, 'control.cjs'), engine], { env:engine==='deepseek-harness' ? {...env, DEEPSEEK_API_KEY:'local-fixture'} : env, windowsHide: true })
    workers.push(p)
    const events = []
    createInterface({ input: p.stdout }).on('line', s => {
      const event = JSON.parse(s)
      if (engine==='deepseek-harness' && event.type==='idle') console.log(event.message)
      events.push(event)
    })
    p.stderr.resume()
    return {
      send(action, data) { p.stdin.write(JSON.stringify({ action, ...data }) + '\n') },
      async get(type) {
        await until(() => events.some(e => e.type === type))
        return events.splice(events.findIndex(e => e.type === type), 1)[0]
      },
      start() { this.send('start', { write: engine === 'antigravity', paths: [project] }) },
    }
  }
  const d = card('deepseek-harness')
  d.send('start', {write:true, paths:[project]})
  assert.match((await d.get('idle')).message,/请先打开/)
  assert.equal(server.clients.size,0)
  if (process.env.DSH_TEST_HARNESS_EXE) {
    // Simulate the native window announcement; real runtime, isolated profile.
    const harness = {pid:process.pid, exe:process.env.DSH_TEST_HARNESS_EXE}
    const dir = join(root,'.dsh','profiles','desktop')
    mkdirSync(dir,{recursive:true})
    const setPlugin = active => writeFileSync(join(dir,'package.json'),
      JSON.stringify({dsh:{profile:{bundles:active?['dsh-solo-agent']:[]}}}))
    const start = () => d.send('start',{harness,write:true,paths:[project]})
    setPlugin(true)
    start()
    assert.match((await d.get('idle')).message,/手机端插件/)
    assert.equal(server.clients.size,0)
    // Never interfere with the user's running plugin. Rebuild the isolated
    // fixture with a dedicated discovery endpoint (no runtime override).
    const probe = new WebSocketServer({host:'127.0.0.1',port:0})
    await once(probe,'listening')
    const port = probe.address().port
    await new Promise(resolve => probe.close(resolve))
    const local = rel => fileURLToPath(new URL(rel,import.meta.url))
    await build({entryPoints:[local('control.ts')],bundle:true,platform:'node',format:'cjs',
      outfile:join(root,'control.cjs'),alias:{'@dsh-solo/protocol':local('../../packages/protocol/src/index.ts')},
      define:{'__DSH_TEST_DISCOVERY_PORT__':String(port)},external:['bufferutil','utf-8-validate']})
    const isolated = card('deepseek-harness')
    setPlugin(false)
    isolated.send('start',{harness,write:true,paths:[project]})
    assert.ok((await isolated.get('qr')).png.startsWith('iVBOR'))
    setPlugin(true)
    assert.match((await isolated.get('idle')).message,/手机端插件/)
    await until(() => server.clients.size === 0)
  }
  const a = card('codex'), b = card('antigravity')
  if (!real) {
    const prefs = join(root, '.dsh-solo', 'desktop-bridge', 'codex')
    mkdirSync(prefs, {recursive:true})
    writeFileSync(join(prefs, 'desktop.json'), JSON.stringify({paths:[project]}))
    const script = join(root, 'app-server')
    const original = readFileSync(script, 'utf8')
    writeFileSync(script, 'process.exit(1)')
    a.send('scan')
    const failed = await a.get('list')
    assert.equal(failed.projectScanOk, false)
    assert.equal(failed.initialized, false)
    assert.match(failed.message, /仅显示上次共享/)
    assert.equal(failed.discoveredCount, 0)
    assert.equal(failed.folders.length, 1)
    const secondRoot = join(root, 'new-project')
    mkdirSync(secondRoot)
    const rows = [project, secondRoot].map((path,i)=>({id:String(i),roots:[{path}]}))
    writeFileSync(script, original.replace('data:[]', 'data:' + JSON.stringify(rows)))
    a.send('scan')
    const refreshed = await a.get('list')
    assert.equal(refreshed.projectScanOk, true)
    assert.equal(refreshed.initialized, true)
    assert.equal(refreshed.discoveredCount, 2)
    assert.equal(refreshed.folders.length, 2)
    assert.deepEqual(refreshed.selected, failed.selected)
    writeFileSync(script, original)
    b.send('login')
    assert.equal(new URL((await b.get('url')).link).hostname, 'accounts.google.com')
    b.send('code', { code: 'fixture' })
    await b.get('list')
  }
  b.send('start', { paths: [project], write: false })
  assert.match((await b.get('idle')).message, /写入/)
  a.start()
  b.start()
  const first = (await a.get('qr')).png
  const second = (await b.get('qr')).png
  assert.ok(first.startsWith('iVBOR') && second.startsWith('iVBOR') && first !== second)
  await until(() => server.clients.size === 2)
  a.send('reset')
  const replacement = (await a.get('qr')).png
  assert.ok(replacement !== first)
  a.send('stop')
  await a.get('idle')
  await until(() => server.clients.size === 1)
  a.start()
  assert.ok((await a.get('qr')).png === replacement)
  await until(() => server.clients.size === 2)
  b.send('stop')
  await b.get('idle')
  await until(() => server.clients.size === 1)
})
