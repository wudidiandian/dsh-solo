// One child per desktop card. Only the parent window reads these pipes.
// No HTTP control endpoint, QR files, login logs or command-line credentials.
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, parse, isAbsolute } from 'node:path'
import { createInterface } from 'node:readline'
import QRCode from 'qrcode'
import { resolveExecutable, launch, initialize, agyArgs, type Engine } from './rpc.js'
import { directory, projects, key, type Project } from './projects.js'
import { startPhone, stationDir } from './phone.js'

import { checkHarness, offline, uncertain, conflict, type Harness } from './deepseek.js'

const provider = process.argv[2]
if (provider !== 'codex' && provider !== 'antigravity' && provider !== 'deepseek-harness') throw Error('Invalid provider')
const engine: Engine = provider
const deep = engine === 'deepseek-harness'
let harness: Harness | undefined
let guarding = false
const google = engine === 'antigravity'
const send = (event: object) => process.stdout.write(JSON.stringify(event) + '\n')
console.log = console.error
const prefs = join(homedir(), '.dsh-solo', 'desktop-bridge', engine)
const settings = join(prefs, 'desktop.json')
let child: ReturnType<typeof launch> | undefined
let login: ChildProcessWithoutNullStreams | undefined
let bridge: Awaited<ReturnType<typeof startPhone>> | undefined
let version = 0
let lastUri = ''
let lastStatus = ''
let checking: AbortController | undefined
let error = '请检查客户端登录状态和项目权限'

function stop() {
  version++
  checking?.abort()
  checking = undefined
  const old = child
  child = undefined
  login?.kill()
  login = undefined
  bridge?.close()
  bridge = undefined
  old?.stop()
  lastUri = lastStatus = ''
}

function report(message: string) {
  stop()
  send({ type: 'idle', message })
}

function safeFolder(path: string) {
  if (!isAbsolute(path) || /^[\\/]{2}/.test(path)) throw Error('Local projects only')
  const real = directory(path)
  if (key(real) !== key(path) || key(real) === key(homedir()) || real === parse(real).root) {
    throw Error('Choose an explicit project')
  }
  return real
}

function loggedIn(exe: string) {
  return promisify(execFile)(exe, ['login', 'status'], {
    windowsHide: true, cwd: homedir(), timeout: 8000,
  }).then(() => true, () => false)
}

async function scan(ticket: number, exe: string) {
  let saved: { paths?: string[], domestic?: boolean } = {}
  try { saved = JSON.parse(readFileSync(settings, 'utf8')) } catch {}
  const selected = new Set<string>()
  if (Array.isArray(saved?.paths)) for (const p of saved.paths) {
    try { selected.add(safeFolder(p)) } catch {}
  }
  if (deep) {
    send({type:'list', folders:[...selected], selected:[...selected], domestic: saved?.domestic === true,
      message:'Harness 已打开，未检测到手机端插件'})
    return
  }
  const loginCheck = google || loggedIn(exe)
  let authorized = true
  const probe = launch(engine, homedir(), () => {}, localEnv(exe))
  child = probe
  let list: Project[] = []
  let warning = ''
  let initialized = false
  try {
    await initialize(engine, probe.rpc)
    initialized = true
    list = await projects(engine, probe.rpc, [], true)
    if (google) await probe.rpc.request('session/list', {})
  } catch (e: any) {
    if (!google) {
      warning = !initialized
        ? 'Codex 初始化失败，请检查运行权限和数据目录。'
        : e.code === -32601 ? '当前 Codex 不支持列出项目，请升级或手动添加。'
        : '读取 Codex 项目失败，请刷新或手动添加。'
      warning += selected.size ? '仅显示上次共享的目录。' : ''
    } else if (e.code === -32000) authorized = false
    else warning = '检测未完成，请刷新或手动添加项目'
  } finally {
    probe.stop()
    if (child === probe) child = undefined
  }
  if (!google) authorized = await loginCheck
  if (ticket !== version) return
  const folders = new Map<string, string>()
  for (const p of list) {
    try { folders.set(key(safeFolder(p.cwd)), p.cwd) } catch {}
  }
  for (const p of selected) folders.set(key(p), p)
  send({ type: 'list', folders: [...folders.values()], selected: [...selected], domestic: saved?.domestic === true,
    ...(google ? {} : { initialized, projectScanOk: !warning, discoveredCount: list.length }),
    agentView: google && !process.env.DSH_AGY_PROFILE ? exe : null,
    message: warning || (!authorized ? '已检测到客户端，请登录' : '已登录  ·  ' + list.length + ' 个本地项目') })
}

function authorize(exe: string) {
  const proc = login = spawn(exe, google ? [...agyArgs(process.env), '--login'] : ['login'],
    { windowsHide: true, cwd: homedir(), timeout: 300000 })
  send({ type: 'login', message: '请在浏览器中完成官方授权' })
  let launched = false
  const collect = (stream: NodeJS.ReadableStream) => {
    const lines = createInterface({ input: stream })
    lines.on('line', line => {
      if (login !== proc || launched) return
      const link = line.replace(/\x1b\[[0-9;]*m/g, '').match(/https:\/\/[^\s<>"']+/)?.[0]
      if (!link) return
      let url
      try { url = new URL(link) } catch { return }
      if (url.username || url.password || url.origin !== (google ? 'https://accounts.google.com' : 'https://auth.openai.com')) return
      launched = true
      send({ type: 'url', link: url.href, google })
    })
  }
  collect(proc.stdout)
  collect(proc.stderr)
  proc.stdin.on('error', () => {})
  proc.on('error', () => { if (login === proc) report('无法启动授权') })
  proc.on('exit', code => {
    if (login !== proc) return
    login = undefined
    if (code !== 0) report('授权未完成，请重试')
    else dispatch({ action: 'scan' })
  })
}

async function update() {
  const current = bridge
  if (!current) return
  const { online, phones, uri } = current.status()
  const message = !online ? '正在连接中转…' : phones ? '已连接手机  ·  ' + phones : '中转在线  ·  等待扫码'
  if (message !== lastStatus) {
    send({ type: 'running', message, online })
    lastStatus = message
  }
  if (!online) {
    lastUri = ''
    return
  }
  if (lastUri === uri) return
  lastUri = uri
  const png = await QRCode.toDataURL(uri, { margin: 4, scale: 6, errorCorrectionLevel: 'M' })
  if (bridge === current && lastUri === uri) send({ type: 'qr', png: png.split(',')[1] })
}
setInterval(() => update().catch(() => report('生成配对码失败')), 750).unref()

function localEnv(exe: string) {
  return { ...process.env, [deep ? 'DSH_HARNESS_EXE' : google ? 'AGY_BIN' : 'CODEX_BIN']: exe }
}

let detected: string | undefined
async function run(msg: any, ticket: number) {
  error = google ? '未找到 Antigravity CLI，请安装 agy 后刷新' : '未找到 Codex，请安装客户端后刷新'
  if (msg.action === 'scan') detected = undefined
  if (deep) {
    harness = msg.harness
    error = uncertain
  }
  const exe = deep ? await checkHarness(harness) : (detected ??= resolveExecutable(engine, process.env))
  if (version !== ticket) return
  error = '客户端启动失败，请检查登录状态并刷新'
  if (msg.action === 'scan') return scan(ticket, exe)
  if (msg.action === 'login' && !deep) return authorize(exe)
  if (msg.action !== 'start') return
  error = '请选择可信的本地项目并确认写入权限'
  const write = msg.write === true
  if (!Array.isArray(msg.paths) || !msg.paths.length || ((google || deep) && !write)) throw Error()
  const paths = msg.paths.map(safeFolder) as string[]
  error = '请检查本地节点配置'
  const config = JSON.parse(readFileSync(join(__dirname, 'nodes.json'), 'utf8').replace(/^\uFEFF/, ''))
  const url = msg.domestic ? config.relayUrl : config.relayUrlIntl
  if (!url) throw Error()
  if (google && !process.env.DSH_AGY_PROFILE) {
    // Listing ACP history can succeed from local files even when the account
    // cannot access models. Never create a conversation as a health check.
    error = '无法获取 Antigravity 模型，请检查网络、账号或重新登录后再试'
    checking = new AbortController()
    const { stdout } = await promisify(execFile)(exe, ['models'], {
      cwd: homedir(), windowsHide: true, timeout: 25000, signal: checking.signal, encoding: 'utf8',
    })
    if (ticket !== version) return
    checking = undefined
    if (!/^\S+\t\S/m.test(stdout)) throw Error()
  }
  error = '启动失败，请检查客户端登录、项目和节点'
  const current = launch(engine, paths[0], () => {
    if (ticket === version) report('客户端进程已退出，请重新启动')
  }, localEnv(exe))
  child = current
  await initialize(engine, current.rpc)
  async function checkAccount() {
    if (google || deep) return true
    const { config } = await current.rpc.request('config/read', { cwd: paths[0], includeLayers: false })
    if (config?.model_provider && config.model_provider !== 'openai') return true
    return loggedIn(exe)
  }
  const [shared, authorized] = await Promise.all([projects(engine, current.rpc, paths, false), checkAccount()])
  if (version !== ticket) return
  if (!authorized) {
    error = 'Codex 尚未登录，请登录后再试'
    throw Error()
  }
  if (shared.some(p => !paths.includes(p.cwd))) throw Error('Project changed')
  if (deep) error = '请检查 Harness ACP 配置和网络'
  const queue = !google && !deep && write && msg.queue === true
  const stateDir = stationDir(engine, url, shared, write, queue)
  const next = await startPhone(current.rpc, paths[0], url, {
    engine, projects: shared, write, queue, stateDir, embedded: true,
    onStatus: () => {
      if (version === ticket) void update().catch(() => report('生成配对码失败'))
    },
    beforeConnect: deep ? async () => {
      if (ticket !== version) throw Error(offline)
      error = uncertain
      await checkHarness(harness)
      if (ticket !== version) throw Error(offline)
    } : undefined,
  })
  if (version !== ticket) return next.close()
  bridge = next
  try {
    mkdirSync(prefs, { recursive: true })
    writeFileSync(settings + '.tmp', JSON.stringify({ paths, domestic: !!msg.domestic }), { mode: 0o600 })
    renameSync(settings + '.tmp', settings)
  } catch { /* sharing works even with read-only preferences */ }
  await update()
}

function harnessError(e: any) {
  return [offline, conflict, uncertain].includes(e?.message) ? e.message : uncertain
}

if (deep) setInterval(async () => {
  const current = bridge
  if (!current || guarding) return
  guarding = true
  try { await checkHarness(harness) }
  catch (e) { if (bridge === current) report(harnessError(e)) }
  finally { guarding = false }
}, 3000).unref()

function dispatch(msg: any) {
  if (msg.action === 'code') {
    const code = msg.code?.trim()
    if (google && login && code && !/[\r\n\0]/.test(code)) login.stdin.write(code + '\n')
    return
  }
  if (msg.action === 'reset') {
    const current = bridge
    current?.reset().catch(() => { if (current === bridge) report('重置失败，请重新检查授权') })
    return
  }
  stop()
  if (msg.action === 'stop') return report('已停止共享')
  const ticket = version
  run(msg, ticket).catch(e => {
    if (ticket === version) report(deep ? (error === uncertain || e.message === conflict || e.message === offline ? harnessError(e) : error) : e.code === -32000 ? '请先登录 Antigravity' : error)
  })
}

const input = createInterface({ input: process.stdin })
input.on('line', line => {
  try { dispatch(JSON.parse(line)) } catch { report('无法处理请求') }
})
input.once('close', () => { stop(); process.exit(0) })
process.stdout.on('error', () => { stop(); process.exit(1) })
