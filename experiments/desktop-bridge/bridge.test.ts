import { antigravityProjects, projects, project } from './projects.js'
import { Approvals } from './approvals.js'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { WebSocketServer, type WebSocket } from 'ws'
import { SecureInitiator } from '../../packages/agent/src/e2ee.js'
import { makeEnvelope } from '../../packages/protocol/src/index.js'
import { allowed, startPhone, stationDir } from './phone.js'
import { ImageUploads } from './images.js'
import { codexHistory, latestStatus } from './history.js'
import { CodexSync } from './codex-sync.js'
import { hash } from './projects.js'
import { createHost } from './host.js'
import { codexModels } from './models.js'
import { denyRequest, initialize, launch, resolveExecutable, type Rpc } from './rpc.js'

test('Codex history reuses a completed prefix and invalidates edited or missing anchors', async () => {
  const root = project('codex', '.')
  const turns = Array.from({ length: 60 }, (_, i) => ({
    id: String(i), status: 'completed', items: [{ type: 'agentMessage', text: String(i) }],
  }))
  const calls: string[] = []
  const rpc: Rpc = {
    onEvent() {}, notify() {},
    async request(method, args: any) {
      if (method === 'thread/read') return { thread: { id: 't', cwd: root.cwd, historyMode: 'paginated' } }
      assert.equal(method, 'thread/turns/list')
      calls.push(args.sortDirection)
      if (args.sortDirection === 'desc') return { data: turns.slice(-args.limit).reverse() }
      const offset = Number(args.cursor ?? 0)
      const next = offset + args.limit
      return { data: turns.slice(offset, next), nextCursor: next < turns.length ? String(next) : null }
    },
  }
  const read = (prefix?: Parameters<typeof codexHistory>[3]) => codexHistory(rpc, 't', root, prefix)
  const first = await read()
  assert.deepEqual(calls.splice(0), ['asc', 'asc', 'asc'])
  turns.push({ id: 'new', status: 'inProgress', items: [{ type: 'agentMessage', text: 'partial' }] })
  const partial = await read(first.prefix)
  assert.equal(partial.busy, true)
  assert.deepEqual(calls.splice(0), ['desc'])
  turns[60].status = 'completed'
  turns[60].items[0].text = 'finished'
  const complete = await read(partial.prefix)
  assert.deepEqual(calls.splice(0), ['desc'])
  assert.deepEqual(complete.events, (await read()).events)
  turns[60].items[0].text = 'edited'
  assert.deepEqual((await read(complete.prefix)).events, (await read()).events)
  turns.pop()
  assert.deepEqual((await read(complete.prefix)).events, first.events)
})

test('Antigravity desktop registry: local folders only, deduped, opt in, no raw project metadata', async t => {
  const profile = mkdtempSync(join(tmpdir(), 'bridge-projects-'))
  const dir = join(profile, 'config', 'projects')
  mkdirSync(dir, { recursive: true })
  const files: string[] = []
  t.after(() => {
    for (const f of files) unlinkSync(f)
    for (const p of [dir, join(profile, 'config'), profile]) rmdirSync(p)
  })
  function write(data: any) {
    const file = join(dir, files.length + '.json')
    files.push(file)
    writeFileSync(file, JSON.stringify(data))
  }
  const uri = pathToFileURL(process.cwd()).href.replace(/^file:\/\/\/([a-z]):/i, 'file:///$1%3A')
  write({ name: 'demo', projectResources: { resources: [
    { folderUri: uri }, { folderUri: uri }, { folderUri: 'file://example.org/private' },
    { folderUri: 'ssh://host/path' }, { folderUri: uri + '/missing-test-dir-000' },
  ] }, permissionGrants: { private: true } })
  write({ name: 'remote', sidecar: { sidecarId: 'remote' },
    projectResources: { resources: [{ folderUri: pathToFileURL(dir).href }] } })
  write(null)
  const shared = [...antigravityProjects(profile).values()]
  assert.equal(shared.length, 1)
  assert.equal(basename(shared[0].cwd), basename(process.cwd()))
  const rpc: Rpc = { onEvent() {}, notify() {}, async request() { throw Error('Unexpected RPC') } }
  const host = createHost('antigravity', process.cwd(), rpc, () => {}, () => {}, { projects: shared })
  const list = await host.listProjects!() as any[]
  assert.deepEqual(Object.keys(list[0]), ['id', 'title'])
  assert.match(list[0].title, /demo/)
  assert.deepEqual(await projects('antigravity', rpc, [], false), [])
})

if (process.env.DSH_TEST_HARNESS_EXE) test('real Harness ACP, isolated profile and local Messages stream',async t=>{
  const home = mkdtempSync(join(process.cwd(),'.generated','desktop-bridge','acp-test-'))
  const root = project('deepseek-harness',home)
  let replies = 0
  const server = createServer((req,res)=>{
    req.resume()
    if (req.method !== 'POST' || !req.url?.includes('/messages')) return res.writeHead(404).end()
    replies++
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const events = [
      {type:'message_start',message:{type:'message',id:'msg_fixture',role:'assistant',model:'deepseek-v4-flash',
        content:[],stop_reason:null,stop_sequence:null,usage:{input_tokens:10,output_tokens:0}}},
      {type:'content_block_start',index:0,content_block:{type:'text',text:''}},
      {type:'content_block_delta',index:0,delta:{type:'text_delta',text:'fixture reply'}},
      {type:'content_block_stop',index:0},
      {type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:2}},
      {type:'message_stop'},
    ]
    for (const event of events) res.write('event: '+event.type+'\ndata: '+JSON.stringify(event)+'\n\n')
    res.end()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.close();server.closeAllConnections()})
  const address=server.address()
  assert.ok(address && typeof address==='object')
  const env={...process.env,DSH_HOME:home,DSH_HARNESS_EXE:process.env.DSH_TEST_HARNESS_EXE,
    DEEPSEEK_BASE_URL:'http://127.0.0.1:'+address.port+'/anthropic',DEEPSEEK_API_KEY:'fixture'}
  const agent=launch('deepseek-harness',home,()=>{},env)
  t.after(()=>agent.stop())
  await initialize('deepseek-harness',agent.rpc)
  const open=()=>createHost('deepseek-harness',home,agent.rpc,()=>{},()=>{},
    {persistent:true,stateDir:home,projects:[root],write:true})
  const host=open()
  await host.listSessions()
  const events:any[]=[]
  host.onSessionEvent((_,event)=>events.push(event))
  const session=await host.createSession({projectId:root.id})
  await session.submitPrompt('fixture question')
  await until(()=>events.some(e=>e.kind==='turn/end'))
  assert.equal(replies,1)
  assert.equal(events.at(-1).data.reason.kind,'completed')
  assert.equal(events.at(-2).data.content[0].text,'fixture reply')
  await wait(500)
  host.close()
  const second=open()
  const rows=await second.listSessions() as any[]
  assert.equal(rows[0]?.id,session.id)
  second.onSessionEvent((_,event)=>events.push(event))
  await (await second.getSession(session.id))!.submitPrompt('fixture followup')
  await until(()=>events.filter(e=>e.kind==='turn/end').length===2)
  assert.equal(replies,2)
  assert.equal((await second.readHistory!(session.id)).length,8)
  second.close()
  await agent.closeInput()
})

test('Antigravity list timeout does not close other sessions or kill the bridge', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'bridge-worker-'))
  const worker = join(cwd, 'acp')
  writeFileSync(worker, `
    require('node:readline').createInterface({input:process.stdin}).on('line', line => {
      const { id, method } = JSON.parse(line)
      if (method !== 'session/list') console.log(JSON.stringify({id, result: {protocolVersion:1}}))
    })
  `)
  let exited = false
  const { rpc, stop, closed } = launch('antigravity', cwd, () => { exited = true }, { ...process.env, AGY_BIN: process.execPath })
  t.after(async () => { stop(); await closed; unlinkSync(worker); rmdirSync(cwd) })
  await initialize('antigravity', rpc)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const list = rpc.request('session/list', {})
  t.mock.timers.tick(30_001)
  await assert.rejects(list, /session\/list timed out/)
  t.mock.timers.reset()
  assert.equal(exited, false)
  assert.equal((await rpc.request('session/new', {})).protocolVersion, 1)
})

test('Windows: find npm Codex outside desktop PATH and respect local overrides', {
  skip: process.platform !== 'win32' || !['x64', 'arm64'].includes(process.arch),
}, t => {
  const root = mkdtempSync(join(tmpdir(), 'bridge npm '))
  const dirs = [root]
  const files: string[] = []
  t.after(() => {
    for (const file of files) unlinkSync(file)
    for (const dir of dirs.reverse()) rmdirSync(dir)
  })
  function fixture(dir: string, name: string) {
    const file = join(dir, name)
    writeFileSync(file, '')
    files.push(file)
    return file
  }
  const cpu = process.arch === 'x64' ? 'x86_64' : 'aarch64'
  for (const part of ['npm', 'node_modules', '@openai', 'codex', 'node_modules', '@openai',
    'codex-win32-' + process.arch, 'vendor', cpu + '-pc-windows-msvc', 'bin']) {
    const next = join(dirs.at(-1)!, part)
    mkdirSync(next)
    dirs.push(next)
  }
  const npm = dirs[1]
  const exe = fixture(dirs.at(-1)!, 'codex.exe')
  fixture(npm, 'codex.cmd')
  assert.equal(resolveExecutable('codex', { Path: '"' + npm + '"' }), exe)
  assert.equal(resolveExecutable('codex', { PATH: '', APPDATA: root }), exe)
  assert.equal(resolveExecutable('codex', { npm_config_prefix: npm }), exe)
  assert.throws(() => resolveExecutable('antigravity', { APPDATA: root }), /AGY_BIN/)
  const cli = join(root, 'Programs', 'DSH-SOLO', 'Antigravity', '1.6.4')
  for (const part of ['Programs', 'DSH-SOLO', 'Antigravity', '1.6.4']) {
    const folder = join(part === 'Programs' ? root : dirs.at(-1)!, part)
    mkdirSync(folder)
    dirs.push(folder)
  }
  const installed = fixture(cli, 'agy.exe')
  const other = fixture(npm, 'agy.exe')
  const agyEnv = { LOCALAPPDATA: root, PATH: npm }
  assert.equal(resolveExecutable('antigravity', agyEnv), installed)
  assert.equal(resolveExecutable('antigravity', { ...agyEnv, AGY_BIN: other }), other)
  const direct = fixture(npm, 'codex.exe')
  assert.equal(resolveExecutable('codex', { PATH: npm }), direct)
  assert.equal(resolveExecutable('codex', { PATH: npm, CODEX_BIN: exe }), exe)
  assert.throws(() => resolveExecutable('codex', { PATH: npm, CODEX_BIN: 'codex.exe' }), /CODEX_BIN/)
})

async function until<T>(get: () => T) {
  for (let tries = 0; tries < 200; tries++) {
    const value = get()
    if (value) return value
    await wait(15)
  }
  throw Error('Missing expected event')
}
test('image handles are bounded, peer-scoped, expiring and never resolve paths or URLs', t => {
  const store = new ImageUploads()
  t.after(() => store.close())
  const image = readFileSync('app/assets/hosts/codex.png')
  const bytes = Buffer.concat([image, Buffer.alloc(256 * 1024)])
  const offer = {transferId: 'picture', size: bytes.length, chunks: 2}
  const chunk = (index: number) => ({transferId: 'picture', index,
    data: bytes.subarray(index * 262144, (index + 1) * 262144).toString('base64')})
  assert.throws(() => store.receive('A','file.offer',{...offer, size: 11 << 20, chunks: 44}))
  store.receive('A','file.offer',offer)
  assert.throws(() => store.receive('B','file.chunk',chunk(0)))
  assert.throws(() => store.receive('A','file.chunk',chunk(1)))
  store.receive('A','file.chunk',chunk(0))
  const file = store.receive('A','file.chunk',chunk(1))
  const ref = {kind: 'upload' as const, name:'a.png', path:file.path}
  assert.throws(() => store.resolve('B',[ref]))
  assert.throws(() => store.resolve('A',[{...ref, path: '/tmp/private.png'}]))
  assert.throws(() => store.resolve('A',[{...ref, kind: 'url', url:'http://localhost'}]))
  assert.throws(() => store.resolve('A',[ref,ref]))
  const resolved = store.resolve('A',[ref])
  assert.equal(resolved.urls[0], 'data:image/png;base64,' + bytes.toString('base64'))
  resolved.consume()
  assert.throws(() => store.resolve('A',[ref]))
  store.receive('A','file.offer',{transferId:'bad',size:4,chunks:1})
  assert.throws(() => store.receive('A','file.chunk',{transferId:'bad',index:0,data:'dGVzdA=='}))
  store.receive('A','file.offer',offer)
  t.mock.method(Date,'now',() => Number.MAX_SAFE_INTEGER)
  assert.throws(() => store.receive('A','file.chunk',chunk(0)))
})

for (const engine of ['codex', 'antigravity', 'deepseek-harness'] as const) test('encrypted loopback: phone -> AgentCore -> simulated ' + engine, async t => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  t.after(() => {
    for (const peer of server.clients) peer.terminate()
    server.close()
  })
  const packets: any[] = []
  const connected = once(server, 'connection').then(([peer]) => {
    const socket = peer as WebSocket
    socket.on('message', data => packets.push(JSON.parse(data.toString())))
    return socket
  })
  await once(server, 'listening')
  const address = server.address()
  assert.ok(typeof address === 'object' && address)
  const calls: any[] = []
  let turn = 0
  let finishAcp!: (value: object) => void
  const rpc: Rpc = {
    onEvent() {}, notify() {},
    async request(method, params) {
      if (method === 'session/new') return { sessionId: 'agy1' }
      if (method === 'session/prompt') return new Promise(resolve => { finishAcp = resolve })
      if (method === 'config/read') return { config: { model: 'unsupported-desktop-model' } }
      if (method === 'model/list') return { data: [
        { model: 'local-default', isDefault: true }, { model: 'alternative' }, { model: 'hidden', hidden: true },
      ] }
      calls.push({ method, params })
      if (method === 'thread/start') return { thread: { id: 't' + (turn + 1) }, sandbox: { type: 'readOnly', networkAccess: false }, approvalPolicy: 'never' }
      if (method === 'turn/start') return { turn: { id: 'r' + ++turn } }
      if (method === 'turn/interrupt') return {}
      throw Error(method)
    },
  }
  const bridge = await startPhone(rpc, process.cwd(), 'ws://127.0.0.1:' + address.port + '/ws', { engine, write: engine !== 'codex' })
  t.after(bridge.close)
  const page = await until(() => bridge.pairing.address)
  const info = await (await fetch(page + '/api/token')).json() as any
  const { key, token } = JSON.parse(Buffer.from(info.pairingCode.split('.')[1], 'base64url').toString())
  const phone = new SecureInitiator(token, key)
  const socket = await connected
  const take = (type: string) => until(() => packets.find(p => p.type === type))
  assert.equal((await take('hello.agent')).payload.deviceToken, token)
  function send(type: string, payload: unknown) {
    socket.send(JSON.stringify({ v: 1, type, peerId: phone.id, payload }))
  }
  send('hello.ok', { role: 'agent', e2ee: 1 })
  send('e2ee.hello', phone.hello())
  const channel = phone.accept((await take('e2ee.welcome')).payload)
  const received: any[] = []
  socket.on('message', data => {
    const frame = JSON.parse(data.toString())
    if (frame.type === 'e2ee.data') received.push(channel.open(frame.payload))
  })
  send('e2ee.data', channel.seal(makeEnvelope('e2ee.ready', {})))
  const snapshot = await until(() => received.find(p => p.type === 'agent.snapshot'))
  assert.equal(snapshot.payload.hostKind, engine)
  if (engine === 'codex') assert.deepEqual(snapshot.payload.models.map((m: any) => m.id), ['local-default', 'alternative'])
  let count = 0
  async function dispatch(action: string, data = {}, sessionId?: string) {
    const reqId = 'req' + ++count
    send('e2ee.data', channel.seal(makeEnvelope('cmd.dispatch', { action, data }, { reqId, sessionId })))
    return (await until(() => received.find(p => p.reqId === reqId))).payload
  }
  assert.equal((await dispatch('device.token.get')).result.token, token)
  assert.ok((await dispatch('device.register', { deviceId: 'ab'.repeat(16) })).result.deviceKey)
  const projectId = (await dispatch('project.list')).result[0].id
  const prompt = '本机测试文本'
  assert.equal((await dispatch('session.prompt', { prompt, projectId: 'forged' })).ok, false)
  assert.equal((await dispatch('session.prompt', { prompt, sessionId: 'elsewhere' })).ok, false)
  assert.equal((await dispatch('session.prompt', { prompt, projectId, attachments: [{}] })).ok, false)
  assert.equal((await dispatch('session.prompt', { prompt, projectId, modelId: 'hidden' })).ok, false)
  assert.equal(calls.length, 0)
  const image = readFileSync('app/assets/hosts/codex.png')
  const offer = await dispatch('file.offer', {transferId:'img',name:'test.png',size:image.length,chunks:1})
  assert.equal(snapshot.payload.capabilities.fileUpload, engine === 'codex')
  assert.equal(offer.ok, engine === 'codex')
  let attachments
  if (engine === 'codex') {
    const result = await dispatch('file.chunk', {transferId:'img',index:0,data:image.toString('base64')})
    assert.equal(result.ok, true)
    attachments = [{kind:'upload', name:'test.png',path:result.result.path}]
    assert.match(result.result.path, /^image:/)
  }
  const sessionId = (await dispatch('session.prompt', { prompt, projectId, attachments })).result.sessionId
  if (engine !== 'codex') {
    assert.equal(sessionId, 'agy1')
    assert.equal(snapshot.payload.capabilities.interactions, true)
    const pending = rpc.onRequest!('session/request_permission', { sessionId,
      toolCall: { title: 'example tool', rawInput: { command: 'private-example' } },
      options: [{ kind: 'allow_once', optionId: 'only-this' }] })
    const card = await until(() => received.find(p => p.payload?.pendingInteractions?.length)?.payload.pendingInteractions[0])
    assert.equal(card.sessionId, sessionId)
    assert.match(card.details, /private-example/)
    const response = { requestId: card.id, response: { approved: true } }
    assert.equal((await dispatch('interaction.respond', response, 'other')).ok, false)
    assert.equal((await dispatch('interaction.respond', response, sessionId)).ok, true)
    assert.deepEqual(await pending, { result: { outcome: { outcome: 'selected', optionId: 'only-this' } } })
    assert.equal((await dispatch('interaction.respond', response, sessionId)).ok, false)
    rpc.onEvent('session/update', { sessionId, update: { sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: 'private-reply' } } })
    finishAcp({ stopReason: 'end_turn' })
    const result = (await dispatch('session.history', { sessionId, limit: 20 })).result
    assert.equal(result.events[2].data.content[0].text, 'private-reply')
    assert.doesNotMatch(JSON.stringify(packets), /private-example|private-reply/)
    return
  }
  assert.equal(sessionId, 't1')
  assert.equal(calls[0].params.sandbox, 'read-only')
  assert.equal(calls[0].params.model, 'local-default')
  assert.equal(calls[1].params.input[0].text, prompt)
  assert.deepEqual(calls[1].params.input[1], {type:'image', url:'data:image/png;base64,'+image.toString('base64')})
  assert.equal((await dispatch('session.prompt',{prompt,projectId,attachments})).ok,false)
  assert.ok(!JSON.stringify(packets).includes(image.toString('base64').slice(0,48)))
  assert.equal((await dispatch('session.prompt', { prompt, sessionId })).ok, false)
  const ids = { threadId: sessionId, turnId: 'r1' }
  rpc.onEvent('item/agentMessage/delta', { ...ids, delta: '回复' })
  rpc.onEvent('item/completed', { ...ids, item: { type: 'agentMessage', text: '回复完成' } })
  rpc.onEvent('turn/completed', { ...ids, turn: { id: 'r1', status: 'completed' } })
  const result = (await dispatch('session.history', { sessionId, limit: 20 })).result
  assert.deepEqual(result.events.map((e: any) => e.kind), ['user/message', 'turn/start', 'assistant/message', 'turn/end'])
  assert.equal(result.events[0].data.source.kind, 'user')
  assert.equal(result.events[2].data.content[0].text, '回复完成')
  assert.equal(received.find(p => p.type === 'session.stream').payload.text, '回复')
  assert.equal((await dispatch('session.prompt', { sessionId, prompt })).ok, true)
  rpc.onEvent('turn/completed', { ...ids, turn: { id: 'r1', status: 'completed' } })
  assert.equal((await dispatch('session.interrupt', { sessionId })).ok, true)
  assert.deepEqual(calls.at(-1), { method: 'turn/interrupt', params: { threadId: sessionId, turnId: 'r2' } })
  rpc.onEvent('turn/completed', { threadId: sessionId, turn: { id: 'r2', status: 'interrupted' } })
  const last = (await dispatch('session.history', { sessionId, limit: 1 })).result
  assert.equal(last.events[0].data.reason.reason.kind, 'user')
  assert.equal(last.hasMore, true)
  assert.equal((await dispatch('session.prompt', { sessionId, prompt })).ok, true)
  rpc.onEvent('error', { threadId: sessionId, turnId: 'r3', willRetry: false,
    error: { message: '{"code":"model_not_found","detail":"sensitive-detail"}' } })
  rpc.onEvent('turn/completed', { threadId: sessionId, turn: { id: 'r3', status: 'failed' } })
  const failed = (await dispatch('session.history', { sessionId, limit: 1 })).result.events[0]
  assert.match(failed.data.reason.error.message, /local-default/)
  assert.doesNotMatch(JSON.stringify(received), /sensitive-detail/)
  assert.equal((await dispatch('session.prompt', { prompt, projectId, modelId: 'alternative' })).ok, true)
  assert.equal(calls.at(-2).params.model, 'alternative')
  rpc.onEvent('turn/completed', { threadId: 't4', turn: { id: 'r4', status: 'failed',
    error: { message: 'Unauthorized', codexErrorInfo: 'unauthorized' } } })
  const auth = (await dispatch('session.history', { sessionId: 't4', limit: 1 })).result.events[0]
  assert.match(auth.data.reason.error.message, /登录/)
  assert.ok(!JSON.stringify(packets).includes(prompt))
})

test('Antigravity ACP v1: async prompt, isolated deltas, cancellation', async () => {
  const calls: string[] = []
  let finish!: (arg: object) => void
  const rpc: Rpc = {
    onEvent() {}, notify(method) { calls.push(method) },
    async request(method) {
      calls.push(method)
      if (method === 'initialize') return { protocolVersion: 1 }
      if (method === 'session/new') return { sessionId: 's1' }
      return new Promise(resolve => { finish = resolve })
    },
  }
  await initialize('antigravity', rpc)
  const received: any[] = []
  const host = createHost('antigravity', process.cwd(), rpc, () => {}, (_, text) => received.push(text))
  host.onSessionEvent((_, e) => received.push(e))
  const [{ id }] = await host.listProjects!() as any[]
  const session = await host.createSession({ projectId: id })
  await session.submitPrompt('test')
  const update = { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } }
  rpc.onEvent('session/update', { sessionId: 'other', update })
  rpc.onEvent('session/update', { sessionId: 's1', update })
  await host.interruptSession!('s1')
  finish({ stopReason: 'cancelled' })
  await wait(0)
  assert.deepEqual(calls, ['initialize', 'session/new', 'session/prompt', 'session/cancel'])
  assert.equal(received.filter(x => x === 'hi').length, 1)
  assert.equal(received.at(-2).data.content[0].text, 'hi')
  assert.equal(received.at(-1).data.reason.kind, 'aborted')
})

test('reject escalation, arbitrary agent methods, file operations and unsafe sandbox', async () => {
  assert.equal(denyRequest('item/commandExecution/requestApproval').result?.decision, 'decline')
  assert.equal(denyRequest('session/request_permission').result?.outcome?.outcome, 'cancelled')
  assert.equal(denyRequest('terminal/create').error?.code, -32601)
  for (const action of ['file.offer', 'file.chunk', 'fs.list_dir', 'session.delete', 'device.token.reset']) {
    assert.equal(allowed(action, {}), false)
  }
  assert.equal(allowed('session.prompt', { cwd: '/tmp', prompt: 'test' }), false)
  const host = createHost('codex', '.', {
    onEvent() {}, notify() {}, async request(method) {
      if (method === 'config/read') return { config: { model_provider: 'local_fixture' } }
      return { sandbox: { type: 'workspaceWrite' } }
    },
  }, () => {}, () => {})
  const [{ id }] = await host.listProjects!() as any[]
  await assert.rejects(host.createSession({ projectId: id }), /sandbox/)
})

test('Codex distinguishes unfinished reads and explicit cancellation in the same turn',async t=>{
  const codexHome = mkdtempSync(join(tmpdir(),'rollout-'))
  const dir = join(codexHome,'sessions')
  mkdirSync(dir)
  const id = randomUUID()
  const path = join(dir,'rollout-test-'+id+'.jsonl')
  const rpc = {codexHome} as Rpc
  const turn = {id:randomUUID(),status:'interrupted',completedAt:null}
  const event = (type:string,turn_id=turn.id)=>JSON.stringify({type:'event_msg',payload:{type,turn_id}})+'\n'
  t.after(()=>{ unlinkSync(path); rmdirSync(dir); rmdirSync(codexHome) })
  writeFileSync(path,event('task_started')+event('turn_aborted',randomUUID()))
  assert.equal(await latestStatus(rpc,{id,path},turn),'inProgress')
  assert.equal(await latestStatus(rpc,{id:randomUUID(),path},turn),'interrupted')
  writeFileSync(path,event('task_started')+event('turn_aborted'))
  assert.equal(await latestStatus(rpc,{id,path},turn),'interrupted')
})

test('queue authorization has its own pairing; phone origins survive changes of scope', async t => {
  const root = project('codex', '.')
  const url = 'wss://relay.example/ws'
  assert.notEqual(stationDir('codex', url, [root], true), stationDir('codex', url, [root], true, true))
  const parent = mkdtempSync(join(tmpdir(), 'bridge-origins-'))
  const folders = ['before', 'after'].map(k => join(parent, 'codex', hash(k)))
  folders.forEach(dir => mkdirSync(dir, {recursive:true}))
  const markers = join(folders[0], 'phone-sessions')
  writeFileSync(markers, hash('phone') + '\n')
  t.after(() => {
    unlinkSync(markers)
    for (const dir of [...folders, join(parent,'codex'), parent]) rmdirSync(dir)
  })
  const rpc: Rpc = {
    onEvent() {}, notify() {},
    async request(method) {
      assert.equal(method, 'thread/list')
      return { data: ['phone','other'].map(id => ({id,cwd:root.cwd})) }
    }
  }
  const host = createHost('codex', root.cwd, rpc, () => {}, () => {}, {
    stateDir: folders[1], projects: [root], persistent:true,
  })
  const items = await host.listSessions() as any[]
  assert.equal(items.find(r => r.id === 'phone').origin, process.env.CODEX_HOME ? 'desktop' : 'phone')
  assert.equal(items.find(r => r.id === 'other').origin,'desktop')
  host.close()
})

for (const transport of ['app-server', 'legacy CLI']) test('queue checks authority and survives lost response via ' + transport, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'bridge-queue-'))
  const root = project('codex', '.', 'only', 'p')
  const row = {id:'test',root,title:'test'}
  const thread = {id:row.id,cwd:root.cwd,projectId:'p',historyMode:'paginated'}
  let sends = 0
  let busy = true
  const rpc: Rpc = {
    onEvent() {}, notify() {},
    async enqueue() { sends++; throw Error('response lost') },
    async request(method) {
      if (method === 'thread/queue/add') {
        if (transport === 'legacy CLI') throw Object.assign(Error('old client'), { code: -32601 })
        sends++
        throw Error('response lost')
      }
      if (method === 'thread/list') return {data:[thread]}
      if (method === 'thread/read') return {thread}
      if (method === 'thread/turns/list') return {data:[{id:'turn',status:busy?'inProgress':'completed'}]}
      throw Error(method)
    }
  }
  const make = (queue = true, write = true) => new CodexSync(rpc,dir,[root],()=>false,queue,write)
  const send = (sync: CodexSync) => sync.submit(row, 'message', 'operation-1')
  for (const sync of [make(false), make(true,false)]) {
    sync.occupied(row.id)
    await assert.rejects(send(sync))
  }
  const sync = make()
  await assert.rejects(send(sync))
  sync.occupied(row.id)
  await assert.rejects(send(sync))
  busy = false
  thread.projectId = 'outside'
  await assert.rejects(send(sync))
  Reflect.deleteProperty(thread, 'projectId')
  thread.cwd = join(root.cwd, 'other')
  await assert.rejects(send(sync))
  thread.cwd = root.cwd
  assert.equal(sends,0)
  await Promise.all([assert.rejects(send(sync)),assert.rejects(send(sync))])
  t.after(() => { unlinkSync(join(dir,'handoff-'+hash(row.id)+'.json')); rmdirSync(dir) })
  const restarted = make()
  restarted.occupied(row.id)
  await assert.rejects(send(restarted))
  assert.equal(sends,1)
})

test('custom Codex: list candidates without replacing the provider default or leaking its settings', async t => {
  const starts: any[] = []
  const rpc: Rpc = {
    onEvent() {}, notify() {}, async request(method, params: any) {
      if (method === 'config/read') return { config: { model_provider: 'private-provider', model: 'company/default' } }
      if (method === 'model/list') {
        assert.equal(params.includeHidden, false)
        return params.cursor ? { data: [{ id: 'second' }, { id: 'first' }] } : {
          data: [{ model: 'first', isDefault: true }, { model: 'hidden', hidden: true },
            { id: 'https://private.example' }, { id: 'invalid id' }], nextCursor: 'page2',
        }
      }
      if (method === 'thread/start') {
        starts.push(params)
        return { thread: { id: String(starts.length) }, model: params.model ?? 'company/default',
          sandbox: { type: 'readOnly', networkAccess: false }, approvalPolicy: 'never' }
      }
      if (method === 'turn/start') return { turn: { id: 'turn' } }
      throw Error(method)
    },
  }
  const host = createHost('codex', process.cwd(), rpc, () => {}, () => {})
  t.after(() => host.close())
  const [{ id: projectId }] = await host.listProjects!() as any[]
  const choices = await host.listModels()
  assert.deepEqual(choices.map((m: any) => m.id), ['first', 'second', 'company/default'])
  assert.ok(!JSON.stringify(choices).includes('private-provider'))
  await assert.rejects(host.createSession({ projectId, model: 'hidden' }))
  await assert.rejects(host.createSession({ projectId, model: 'forged' }))
  assert.equal((await host.createSession({ projectId })).model, 'company/default')
  assert.equal(starts[0].model, undefined)
  const chosen = await host.createSession({ projectId, model: 'second' })
  assert.equal(starts[1].model, 'second')
  assert.equal(starts[1].modelProvider, undefined)
  const events: any[] = []
  host.onSessionEvent((_, e) => events.push(e))
  await chosen.submitPrompt('test')
  rpc.onEvent('turn/completed', { threadId: chosen.id, turn: { id: 'turn', status: 'failed',
    error: { message: 'model_not_found: private-provider' } } })
  const failure = events.at(-1).data.reason.error.message
  assert.match(failure, /second/)
  assert.doesNotMatch(failure, /private-provider/)
  assert.equal(starts.length, 2)
})

test('custom Codex: keep the configured model when discovery fails, never select a fallback implicitly', async () => {
  for (const response of [null, { data: [] }, { data: [{ id: 'candidate' }] }]) {
    const catalog = await codexModels({
      onEvent() {}, notify() {}, async request(method) {
        if (method === 'config/read') return { config: { model_provider: 'custom', model: 'local' } }
        if (!response) throw Error('offline')
        return response
      },
    }, '.')
    assert.deepEqual(catalog.ids, response?.data.length ? ['candidate', 'local'] : ['local'])
    assert.equal(catalog.preferred, undefined)
    assert.equal(catalog.retry, !response?.data.length)
  }
})

// Opt in explicitly. An isolated CLI profile targets a loopback-only fixture.
if (process.env.DSH_TEST_CODEX === '1') test('real Codex stdio + local Responses fixture', async t => {
  const base = join(process.cwd(), '.generated', 'bridge-check')
  mkdirSync(base, { recursive: true })
  const home = mkdtempSync(join(base, 'profile-'))
  const cwd = mkdtempSync(join(base, 'fixture-'))
  let requests = 0
  let finishTurn!: () => void
  const hold = new Promise<void>(resolve => { finishTurn = resolve })
  const image = 'data:image/png;base64,' + readFileSync('app/assets/hosts/codex.png').toString('base64')
  const imageRequests: number[] = []
  const requestedModels: string[] = []
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    if (req.method !== 'POST' || req.url !== '/v1/responses') {
      res.writeHead(404).end()
      return
    }
    requests++
    const body = Buffer.concat(chunks).toString()
    requestedModels.push(JSON.parse(body).model)
    if (body.includes('input_image') && body.includes('data:image/')) imageRequests.push(requests)
    if (requests === 6) await hold
    const item = { type: 'message', id: 'msg_local', role: 'assistant', content: [] }
    const answer = { ...item, content: [{ type: 'output_text', text: 'local reply', annotations: [] }] }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const events = [
      { type: 'response.created', response: { id: 'resp_local', status: 'in_progress' } },
      { type: 'response.output_item.added', output_index: 0, item },
      { type: 'response.output_text.delta', item_id: item.id, output_index: 0, content_index: 0, delta: 'local reply' },
      { type: 'response.output_item.done', output_index: 0, item: answer },
      { type: 'response.completed', response: { id: 'resp_local', status: 'completed', output: [answer] } },
    ]
    for (const event of events) res.write('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n')
    res.end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.close(); server.closeAllConnections() })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  writeFileSync(join(home, 'config.toml'), [
    'model_provider = "local_fixture"', 'model = "gpt-5.4"', 'check_for_update_on_startup = false',
    '[windows]', 'sandbox = "unelevated"',
    '[model_providers.local_fixture]', 'name = "Local fixture"', 'wire_api = "responses"',
    'base_url = "http://127.0.0.1:' + addr.port + '/v1"', 'request_max_retries = 0', 'stream_max_retries = 0',
  ].join('\n'))
  const env = { ...process.env, CODEX_HOME: home } as NodeJS.ProcessEnv
  for (const name of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_ORG_ID']) delete env[name]
  const { rpc, stop } = launch('codex', cwd, () => {}, env)
  t.after(() => stop())
  await initialize('codex', rpc)
  const request = rpc.request.bind(rpc)
  rpc.request = async (method, params) => {
    const result = await request(method, params)
    if (method === 'thread/start') assert.equal(result.modelProvider, 'local_fixture')
    return result
  }
  const events: any[] = []
  const chunks: string[] = []
  await rpc.request('project/create', { name: 'Local demo', roots: [{ path: cwd }], idempotencyKey: randomUUID() })
  const roots = await projects('codex', rpc, [cwd], true)
  assert.equal(roots.length, 1)
  assert.ok(roots[0].projectId)
  const host = createHost('codex', cwd, rpc, () => {}, (_, text) => chunks.push(text), { projects: roots, persistent: true })
  const candidates = (await host.listModels() as any[]).map(m => m.id)
  assert.ok(candidates.includes('gpt-5.4'))
  host.onSessionEvent((_, e) => events.push(e))
  const [{ id }] = await host.listProjects!() as any[]
  const s = await host.createSession({ projectId: id })
  await s.submitPrompt('Say local reply')
  const end = await until(() => events.find(e => e.kind === 'turn/end'))
  assert.equal(end.data.reason.kind, 'completed')
  assert.equal(requests, 1)
  assert.equal(requestedModels[0], 'gpt-5.4')
  assert.equal(chunks.join(''), 'local reply')
  assert.equal(events.find(e => e.kind === 'assistant/message').data.content[0].text, 'local reply')
  assert.equal((await rpc.request('thread/read', { threadId: s.id })).thread.projectId, roots[0].projectId)
  // Keep the original reader and the desktop app running simultaneously.
  const second = launch('codex', cwd, () => {}, env)
  t.after(() => second.stop())
  await initialize('codex', second.rpc)
  const reopened = createHost('codex', cwd, second.rpc, () => {}, () => {}, { projects: roots, persistent: true, write: true })
  const list = await reopened.listSessions() as any[]
  assert.equal(list[0]?.id, s.id)
  const history = await reopened.readHistory!(s.id)
  assert.deepEqual(history.map(e => e.kind), events.map(e => e.kind))
  assert.deepEqual(history.map(e => e.seqId), events.map(e => e.seqId))
  const resumed = await reopened.getSession(s.id)
  assert.equal(resumed!.id, s.id)
  const replies: any[] = []
  reopened.onSessionEvent((_, e) => replies.push(e))
  await resumed!.submitPrompt('Reply again')
  await until(() => replies.find(e => e.kind === 'turn/end'))
  assert.equal(requests, 2)
  assert.equal((await reopened.readHistory!(s.id)).length, 8)
  await wait(250)
  await second.rpc.request('thread/resume', { threadId: s.id, excludeTurns: true, cwd,
    runtimeWorkspaceRoots: [cwd], sandbox: 'read-only', approvalPolicy: 'never' })
  await assert.rejects(host.getSession(s.id), { code: 'CODEX_THREAD_BUSY' })
  assert.equal(requests, 2)
  const fork = await host.forkSession(s.id)
  assert.notEqual(fork, s.id)
  assert.equal((await host.readHistory!(fork)).length, 8)
  await (await host.getSession(fork))!.submitPrompt('Use fork')
  await until(() => events.filter(e => e.kind === 'turn/end').length === 2)
  assert.equal(requests, 3)
  second.stop()
  await second.closed
  await (await host.getSession(s.id))!.submitPrompt('Original again')
  await until(() => events.filter(e => e.kind === 'turn/end').length === 3)
  assert.equal(requests, 4)
  assert.equal((await host.readHistory!(s.id)).length, 12)
  const phone = createHost('codex', cwd, rpc, () => {}, () => {}, {
    projects: roots, persistent: true, write: true, queue: true, stateDir: home,
  })
  t.after(() => phone.close())
  await phone.listSessions()
  const own = await phone.createSession({ projectId: id })
  const mine: any[] = []
  phone.onSessionEvent((_, e) => mine.push(e))
  await own.submitPrompt('', [image])
  await until(() => mine.some(e => e.kind === 'turn/end'))
  assert.ok(imageRequests.includes(5), 'Codex should pass a mobile image to the model')
  await wait(500)
  const desktop = launch('codex', cwd, () => {}, env)
  t.after(() => desktop.stop())
  await initialize('codex', desktop.rpc)
  await desktop.rpc.request('thread/resume', { threadId: own.id, excludeTurns: true, cwd,
    runtimeWorkspaceRoots: [cwd], sandbox: 'workspace-write', approvalPolicy: 'on-request' })
  await assert.rejects(phone.getSession(own.id), { code: 'CODEX_THREAD_BUSY' })
  const submission = { sessionId: own.id, prompt: 'queue from phone', operationId: 'isolated-queue-1' }
  await phone.desktopAction('session.queue', submission)
  await assert.rejects(phone.desktopAction('session.queue', submission))
  for (let i = 0; i < 60 && requests < 6; i++) await wait(250)
  assert.equal(requests,6)
  await wait(850)
  const mid = await phone.desktopAction('session.sync', submission) as any
  const midHistory = await phone.readHistory!(own.id)
  finishTurn()
  assert.equal(mid.desktop,'running')
  assert.notEqual(midHistory.at(-1)?.kind,'turn/end')
  for (let i = 0; i < 40; i++) {
    await wait(250)
    await phone.desktopAction('session.sync', submission)
    if ((await phone.readHistory!(own.id)).length === 8) break
  }
  assert.equal(requests, 6)
  const confirmed = await phone.readHistory!(own.id)
  assert.equal(confirmed.length, 8)
  assert.equal((confirmed.at(-1)?.data as any)?.reason?.kind, 'completed')
  assert.equal((await phone.desktopAction('session.sync', submission) as any).desktop, undefined)
  await assert.rejects(phone.desktopAction('session.queue', submission))
  // A desktop-origin thread can share the directory but have no project ID.
  const native = await desktop.rpc.request('thread/start', {cwd, ephemeral: false,
    runtimeWorkspaceRoots: [cwd], sandbox: 'read-only', approvalPolicy: 'never'})
  const nativeId = native.thread.id
  let desktopDone = false
  desktop.rpc.onEvent = (method, p) => {
    if (method === 'turn/completed' && p.threadId === nativeId) desktopDone = true
  }
  await desktop.rpc.request('turn/start', {threadId:nativeId, input:[{type:'text',text:'desktop first',text_elements:[]}]})
  await until(() => desktopDone)
  const paired = createHost('codex', cwd, rpc, () => {}, () => {}, {
    projects: roots, persistent: true, write: true, queue: true, stateDir: home,
  })
  t.after(() => paired.close())
  assert.ok((await paired.listSessions() as any[]).some(v => v.id === nativeId && v.origin === 'desktop'))
  await assert.rejects(paired.getSession(nativeId), {code:'CODEX_THREAD_BUSY'})
  const follow = {sessionId:nativeId, prompt:'继续桌面原会话', operationId:'queue-from-desktop'}
  await paired.desktopAction('session.queue',follow,[image])
  for (let i = 0; i < 40; i++) {
    await wait(250)
    await paired.desktopAction('session.sync', follow)
    if ((await paired.readHistory!(nativeId)).length === 8) break
  }
  assert.equal(requests, 8)
  assert.ok(imageRequests.includes(8), 'Codex should pass a queued image to the model')
  assert.equal((await paired.readHistory!(nativeId)).length,8)
  await assert.rejects(paired.desktopAction('session.archive',follow))
  desktop.stop()
  await desktop.closed
  await assert.rejects(phone.desktopAction('session.archive', { sessionId: s.id }))
  await phone.desktopAction('session.archive', submission)
  assert.ok((await phone.desktopAction('session.archived', {}) as any[]).some(row => row.id === own.id))
  await phone.desktopAction('session.unarchive', submission)
  assert.ok((await phone.listSessions() as any[]).some(row => row.id === own.id && row.origin === 'phone'))
  const alternate = candidates.find(id => id !== 'gpt-5.4')
  if (alternate) {
    const selected = await host.createSession({ projectId: id, model: alternate })
    await selected.submitPrompt('Selected model')
    await until(() => requestedModels.length === 9)
    assert.equal(requestedModels[8], alternate)
  }
})


test('Antigravity ACP: filter projects, release after turn, reload and continue, approve only once, select advertised model', async () => {
  const roots = [project('antigravity', '.'), project('antigravity', 'experiments')]
  const approvals = new Approvals(() => {})
  const calls: any[] = []
  let finish!: (result: object) => void
  const models = { configOptions: [{ id: 'catalog', category: 'model', currentValue: 'default',
    options: [{ value: 'default' }, { value: 'example' }] }] }
  const rpc: Rpc = {
    onEvent() {}, notify() {},
    async request(method, params: any) {
      calls.push({ method, params })
      if (method === 'session/close') return {}
      if (method === 'session/list') return params.cursor
        ? { sessions: [{ sessionId: 'old', cwd: roots[1].cwd, title: 'History' }] }
        : { sessions: [{ sessionId: 'private', cwd: tmpdir() }], nextCursor: 'page-2' }
      if (method === 'session/load') {
        for (const [type, text] of [['user','hello'], ['agent','hi'], ['agent','!']]) {
          rpc.onEvent('session/update', { sessionId: params.sessionId, update: {
            sessionUpdate: type + '_message_chunk', content: { type: 'text', text },
          } })
        }
        return models
      }
      if (method === 'session/prompt') return new Promise(resolve => { finish = resolve })
      if (method === 'session/new') return { sessionId: 'new', ...models }
      if (method === 'session/set_config_option') return {}
      throw Error(method)
    },
  }
  rpc.supportsClose = true
  const host = createHost('antigravity', process.cwd(), rpc, () => {}, () => {},
    { persistent: true, write: true, projects: roots, approvals })
  assert.deepEqual((await host.listSessions() as any[]).map(s => s.id), ['old'])
  assert.equal(JSON.stringify(await host.listProjects!()).includes('cwd'), false)
  await assert.rejects(host.readHistory!('private'))
  const [history, session] = await Promise.all([host.readHistory!('old'), host.getSession('old')])
  assert.equal(calls.filter(c => c.method === 'session/load').length, 1)
  assert.equal((history[2].data as any).content[0].text, 'hi!')
  await session!.submitPrompt('continue')
  assert.equal((await host.listSessions() as any[])[0].origin, 'cli')
  const params = { sessionId: 'old', toolCall: { title: 'Edit demo' },
    options: [{ kind: 'allow_always', optionId: 'never' }, { kind: 'allow_once', optionId: 'once' }] }
  const result = rpc.onRequest!('session/request_permission', params)
  const [card] = approvals.snapshot()
  assert.throws(() => approvals.respond('other', card.id, { approved: true }))
  approvals.respond('old', card.id, { approved: true })
  assert.deepEqual(await result, { result: { outcome: { outcome: 'selected', optionId: 'once' } } })
  assert.throws(() => approvals.respond('old', card.id, { approved: true }))
  const denied = rpc.onRequest!('session/request_permission', params)
  finish({ stopReason: 'end_turn' })
  assert.deepEqual(await denied, denyRequest('session/request_permission'))
  assert.equal((await host.readHistory!('old')).length, 7)
  assert.equal(calls.filter(c => c.method === 'session/close').length, 1)
  await host.getSession('old')
  assert.equal(calls.filter(c => c.method === 'session/load').length, 2)
  const next = await host.createSession({ projectId: roots[0].id, model: 'example' })
  assert.equal(next.model, 'example')
  assert.equal(calls.at(-2).params.cwd, roots[0].cwd)
  assert.deepEqual(calls.at(-1).params, { sessionId: 'new', configId: 'catalog', value: 'example' })
  await next.submitPrompt('new')
  const mobile = (await host.listSessions() as any[]).find(s => s.id === next.id)
  assert.equal(mobile.origin, 'phone')
  assert.equal(mobile.deletable, false)
  finish({ stopReason: 'end_turn' })
})

test('Codex: refuse active desktop turns, foreign projects and stale approvals', async () => {
  const root = project('codex', '.', 'test', 'p')
  const approvals = new Approvals(() => {})
  const thread = { id: 'test', cwd: root.cwd, projectId: 'p', historyMode: 'paginated' }
  let busy = true
  const rpc: Rpc = {
    onEvent() {}, notify() {},
    async request(method, params: any) {
      if (method === 'thread/list') return { data: [thread, { ...thread, id: 'other', projectId: 'outside' }] }
      if (method === 'thread/read') return { thread }
      if (method === 'thread/turns/list') return { data: [{ status: busy ? 'inProgress' : 'completed',
        items: [{ type: 'agentMessage', text: 'ready' }] }] }
      if (method === 'thread/resume') return { ...params, thread, sandbox: { type: 'workspaceWrite', networkAccess: false } }
      if (method === 'turn/start') return { turn: { id: 'current' } }
      throw Error(method)
    },
  }
  const host = createHost('codex', root.cwd, rpc, () => {}, () => {},
    { persistent: true, write: true, projects: [root], approvals })
  assert.equal((await host.listSessions()).length, 1)
  await assert.rejects(host.getSession('other'))
  await assert.rejects(host.getSession('test'), /等待/)
  busy = false
  await (await host.getSession('test'))!.submitPrompt('do something')
  const method = 'item/commandExecution/requestApproval'
  const params = { threadId: 'test', turnId: 'current', command: 'example' }
  assert.deepEqual(await rpc.onRequest!(method, { ...params, turnId: 'stale' }), denyRequest(method))
  const file = 'item/fileChange/requestApproval'
  assert.deepEqual(await rpc.onRequest!(file, { ...params, grantRoot: '.', reason: 'persist' }), denyRequest(file))
  const reply = rpc.onRequest!(method, params)
  approvals.respond('test', approvals.snapshot()[0].id, { approved: true })
  assert.deepEqual(await reply, { result: { decision: 'accept' } })
})

if (process.env.DSH_TEST_AGY === '1') test('real Antigravity: list sessions and open local pairing page without prompting', async t => {
  const cwd = join(process.cwd(), '.generated', 'bridge-demo')
  mkdirSync(cwd, { recursive: true })
  const { rpc, stop } = launch('antigravity', cwd, () => {})
  t.after(() => stop())
  await initialize('antigravity', rpc)
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  t.after(() => {
    for (const peer of server.clients) peer.terminate()
    server.close()
  })
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const stateDir = mkdtempSync(join(tmpdir(), 'bridge-agy-'))
  try {
    const bridge = await startPhone(rpc, cwd, 'ws://127.0.0.1:' + addr.port, {
      engine: 'antigravity', write: true, stateDir,
    })
    try {
      const page = await until(() => bridge.pairing.address)
      assert.equal((await fetch(page)).status, 200)
    } finally { bridge.close() }
  } finally {
    for (const name of ['device-token', 'pairing-key.json']) {
      try { unlinkSync(join(stateDir, name)) } catch (e: any) { if (e.code !== 'ENOENT') throw e }
    }
    rmdirSync(stateDir)
  }
})

test('restart keeps scoped pairing identity', async t => {
  const stateDir = mkdtempSync(join(tmpdir(), 'bridge-pair-'))
  t.after(() => {
    for (const f of ['device-token','pairing-key.json']) unlinkSync(join(stateDir, f))
    rmdirSync(stateDir)
  })
  const rpc: Rpc = { onEvent() {}, notify() {}, async request(method) {
    if (method === 'thread/list') return { data: [] }
    if (method === 'config/read') return { config: { model_provider: 'local_fixture' } }
    throw Error(method)
  } }
  async function readCode() {
    const bridge = await startPhone(rpc, process.cwd(), 'ws://127.0.0.1:1', { stateDir })
    try {
      const page = await until(() => bridge.pairing.address)
      const info = await (await fetch(page + '/api/token')).json() as any
      return info.pairingCode
    } finally { bridge.close() }
  }
  const before = await readCode()
  assert.ok(before)
  assert.ok(before === await readCode())
})

test('Harness ACP keeps only workstation chats, reloads their history and resumes without replay',async t=>{
  const tmp = mkdtempSync(join(tmpdir(),'harness-test-'))
  const root = project('deepseek-harness','.')
  const rows = [{sessionId:'desktop',cwd:root.cwd,title:'Private'}]
  const calls:string[]=[]
  const rpc:Rpc = {
    supportsClose:true, onEvent(){},notify(){},
    async request(method,params:any) {
      calls.push(method)
      if(method === 'session/list') return {sessions:rows}
      if(method === 'session/new') {
        rows.push({sessionId:'own',cwd:root.cwd,title:'Local'})
        return {sessionId:'own'}
      }
      if(method === 'session/resume' || method === 'session/close') return {}
      if(method === 'session/prompt') {
        rpc.onEvent('session/update',{sessionId:params.sessionId,update:{
          sessionUpdate:'agent_message_chunk',content:{type:'text',text:'ok'}
        }})
        return {stopReason:'end_turn'}
      }
      throw Error(method)
    },
  }
  const open = ()=>createHost('deepseek-harness',root.cwd,rpc,()=>{},()=>{},
    {persistent:true,stateDir:tmp,write:true,projects:[root]})
  t.after(()=>{
    unlinkSync(join(tmp,'phone-sessions'))
    unlinkSync(join(tmp,'acp-'+hash([process.env.DSH_HOME,'own'])+'.jsonl'))
    rmdirSync(tmp)
  })
  const first=open()
  assert.deepEqual(await first.listSessions(),[])
  const session=await first.createSession({projectId:root.id})
  await session.submitPrompt('hello')
  await until(()=>calls.includes('session/close'))
  first.close()
  const second=open()
  assert.deepEqual((await second.listSessions() as any[]).map(s=>s.id),['own'])
  await assert.rejects(second.getSession('desktop'))
  assert.equal((await second.readHistory!('own')).length,4)
  assert.ok(!calls.includes('session/resume'))
  await (await second.getSession('own'))!.submitPrompt('next')
  await until(()=>calls.filter(c=>c==='session/close').length===2)
  assert.equal((await second.readHistory!('own')).length,8)
  assert.equal(calls.filter(c=>c==='session/resume').length,1)
  second.close()
})
