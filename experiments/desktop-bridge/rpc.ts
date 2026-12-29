import { harnessArgs } from './deepseek.js'
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { delimiter, isAbsolute, join } from 'node:path'
import { statSync } from 'node:fs'

export type Engine = 'codex' | 'antigravity' | 'deepseek-harness'
export interface Rpc {
  codexHome?: string
  supportsClose?: boolean
  openWriter?(onExit: () => void): Promise<Writer>
  enqueue?(id: string, text: string, cwd: string): Promise<void>
  request(method: string, params: object): Promise<any>
  notify(method: string, params: object): void
  onRequest?(method: string, params: any): Promise<object>
  onEvent(method: string, params: any): void
}
export interface Writer { rpc: Rpc, close(): Promise<void> }

function isFile(path: string) {
  try { return statSync(path).isFile() } catch { return false }
}

// A normal PowerShell window doesn't inherit Codex Desktop's private PATH.
function findDesktopCodex(env: NodeJS.ProcessEnv) {
  const root = env.SystemRoot ?? env.SYSTEMROOT
  if (!root || !isAbsolute(root)) return
  try {
    const powershell = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const install = execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command',
      '(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation'],
      { encoding: 'utf8', windowsHide: true, timeout: 20000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    const exe = join(install, 'app', 'resources', 'codex.exe')
    if (isAbsolute(install) && isFile(exe)) return exe
  } catch { /* Appx unavailable, use PATH or npm */ }
}

// Windows npm exposes codex.cmd / codex.ps1 on PATH. Resolve their native
// binary directly, without invoking a shell or relying on the desktop app's PATH.
function findNpmCodex(dirs: string[], env: NodeJS.ProcessEnv) {
  const cpu = process.arch === 'x64' ? 'x86_64' : process.arch === 'arm64' ? 'aarch64' : null
  if (!cpu) return
  const prefixes = dirs.filter(dir => isFile(join(dir, 'codex.cmd')) || isFile(join(dir, 'codex.ps1')))
  if (env.npm_config_prefix) prefixes.push(env.npm_config_prefix)
  if (env.APPDATA) prefixes.push(join(env.APPDATA, 'npm'))
  for (const prefix of new Set(prefixes.filter(isAbsolute))) {
    const modules = join(prefix, 'node_modules', '@openai')
    const cli = join(modules, 'codex')
    const platform = 'codex-win32-' + process.arch
    const roots = [join(cli, 'node_modules', '@openai', platform), join(modules, platform), cli]
    for (const root of roots) {
      for (const subdir of ['bin', 'codex']) {
        const exe = join(root, 'vendor', cpu + '-pc-windows-msvc', subdir, 'codex.exe')
        if (isFile(exe)) return exe
      }
    }
  }
}

export function resolveExecutable(engine: Engine, env: NodeJS.ProcessEnv) {
  const acp = engine === 'antigravity'
  if (engine === 'deepseek-harness') {
    const file = env.DSH_HARNESS_EXE
    if (!file || !isAbsolute(file) || !isFile(file)) throw Error('Missing Harness desktop')
    return file
  }
  const variable = acp ? 'AGY_BIN' : 'CODEX_BIN'
  const override = env[variable]
  if (override) {
    if (!isAbsolute(override) || !isFile(override)) throw Error(variable + ' must point to an existing absolute executable path')
    return override
  }
  const windows = process.platform === 'win32'
  const name = (acp ? 'agy' : 'codex') + (windows ? '.exe' : '')
  // A binary under .generated can inherit a Windows low integrity label,
  // preventing writes to the user's normal CLI profile even after OAuth.
  if (acp && windows && env.LOCALAPPDATA && isAbsolute(env.LOCALAPPDATA)) {
    const installed = join(env.LOCALAPPDATA, 'Programs', 'DSH-SOLO', 'Antigravity', '1.6.4', name)
    if (isFile(installed)) return installed
  }
  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter)
    .map(dir => dir.trim().replace(/^"|"$/g, '')).filter(isAbsolute)
  if (process.platform === 'darwin' && !acp) {
    const app = '/Applications/Codex.app/Contents/Resources/codex'
    if (isFile(app)) return app
  }
  const direct = dirs.map(dir => join(dir, name)).find(isFile)
  if (windows && !acp && !direct?.includes('OpenAI.Codex_')) {
    const desktop = findDesktopCodex(env)
    if (desktop) return desktop
  }
  if (direct) return direct
  if (acp && windows && env.LOCALAPPDATA) {
    const installed = join(env.LOCALAPPDATA, 'agy', 'bin', name)
    if (isFile(installed)) return installed
  }
  if (windows && !acp) {
    const npm = findNpmCodex(dirs, env)
    if (npm) return npm
  }
  throw Error('Cannot locate ' + name + '. Set ' + variable + ' to its absolute path')
}

export function agyArgs(env: NodeJS.ProcessEnv) {
  const dir = env.DSH_AGY_PROFILE
  if (dir && !isAbsolute(dir)) throw Error('DSH_AGY_PROFILE must be absolute')
  return ['acp', '--sandbox', '--process-per-session', '--disable-telemetry', ...(dir ? ['--gemini-dir', dir] : [])]
}

// Neither the executable nor its arguments come from a mobile request.
export function launch(engine: Engine, cwd: string, onExit: (why: Error) => void, env = process.env) {
  const dsh = engine === 'deepseek-harness'
  const acp = engine !== 'codex'
  const executable = resolveExecutable(engine, env)
  if (!acp) console.log('[bridge] Codex source:', env.CODEX_BIN ? 'CODEX_BIN'
    : executable.includes('OpenAI.Codex_') ? 'Desktop' : executable.includes('node_modules') ? 'npm' : 'PATH')
  const child = spawn(executable, dsh ? harnessArgs(executable) : acp ? agyArgs(env) : ['app-server', '--stdio'], {
    cwd, env: dsh ? { ...env, ELECTRON_RUN_AS_NODE: "1" } : env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
  })
  const pending = new Map<number, (error?: Error | { code: number, message?: string }, value?: unknown) => void>()
  const promptTimers = new Map<string, NodeJS.Timeout>()
  let next = 0
  let closed = false
  const exited = new Promise<void>(resolve => child.once('close', () => resolve()))
  const writers = new Set<() => void>()
  function stop(why = new Error('Agent stopped')) {
    if (closed) return
    closed = true
    for (const shutdown of writers) shutdown()
    for (const done of pending.values()) done(why)
    child.stdin.destroy()
    child.stdout.destroy()
    if (child.exitCode == null) child.kill()
    onExit(why)
  }
  child.once('error', stop)
  child.stdin.once('error', stop)
  child.stdout.once('error', stop)
  child.once('exit', () => stop())
  function write(message: object) {
    if (closed) throw Error('Agent is offline')
    child.stdin.write(JSON.stringify(acp ? { jsonrpc: '2.0', ...message } : message) + '\n')
  }
  const rpc: Rpc = {
    codexHome: env.CODEX_HOME,
    onEvent() {},
    notify(method, params) { write({ method, params }) },
    request(method, params) {
      if (closed) return Promise.reject(Error('Agent is offline'))
      const id = ++next
      return new Promise((resolve, reject) => {
        const sessionId = acp && method === 'session/prompt' ? (params as { sessionId: string }).sessionId : undefined
        const timer = setTimeout(() => {
          const error = Object.assign(Error(method + ' timed out'), { code: 'ETIMEDOUT' })
          // A catalog lookup owns no session. Ignore late responses by id
          // without disconnecting working custom-provider sessions.
          if (!acp && method === 'model/list') return pending.get(id)?.(error)
          if (!acp) return stop(error)
          // Each ACP session has its own worker. A slow worker or list query
          // must not tear down the bridge, other sessions, or the relay.
          pending.get(id)?.(error)
          console.warn('[bridge]', engine, method, '超时，保留其他会话的连接')
          if (sessionId && !closed) rpc.notify('session/cancel', { sessionId })
        }, sessionId ? 600_000 : 30_000)
        if (sessionId) promptTimers.set(sessionId, timer)
        pending.set(id, (err, result) => {
          clearTimeout(timer)
          if (sessionId) promptTimers.delete(sessionId)
          pending.delete(id)
          if (!err) return resolve(result)
          if (err instanceof Error) return reject(err)
          if (!acp && method === 'thread/resume' && err.code === -32600 &&
              /already has an active writer/i.test(err.message ?? '')) {
            return reject(Object.assign(Error('Codex 会话正由其他应用占用，请关闭那边的会话后重试。'),
              { code: 'CODEX_THREAD_BUSY' }))
          }
          // JSON-RPC responses carry an id but no method. Use the original
          // request here, without forwarding private server error details.
          const hint = dsh ? '请检查 DeepSeek Harness 的 ACP 配置、模型和账号' : acp && err.code === -32000 ? '请先运行 node experiments/desktop-bridge/run.mjs login antigravity 完成登录'
            : acp && err.code === -32002 ? 'Antigravity CLI 不能打开此会话'
            : acp && method === 'session/list' && err.code === -32603
              ? 'Antigravity 会话列表初始化失败，请检查 CLI 日志及用户数据目录的写入权限' : ''
          reject(Object.assign(Error([method, 'RPC error', err.code, hint].join(' ').trim()), { code: err.code }))
        })
        write({ id, method, params })
      })
    },
  }
  createInterface({ input: child.stdout }).on('line', line => {
    if (closed || !line.trim()) return
    try {
      const { method, params, id, result, error } = JSON.parse(line)
      if (acp && (method === 'session/update' || method === 'session/request_permission')) {
        promptTimers.get(params?.sessionId)?.refresh()
      }
      if (!method) {
        pending.get(id)?.(error, result)
      } else if (id == null) {
        rpc.onEvent(method, params)
      } else {
        const reply = (response: object) => { if (!closed) write({ ...(acp ? { jsonrpc: '2.0' } : {}), id, ...response }) }
        if (rpc.onRequest) void rpc.onRequest(method, params).then(reply, () => reply(denyRequest(method)))
        else reply(denyRequest(method))
      }
    } catch { stop(Error('Invalid local agent response')) }
  })
  // A long-lived reader never acquires write ownership. Each turn gets its
  // own stdio connection, so closing one cannot interrupt another thread.
  if (!acp) rpc.openWriter = async onClosed => {
    if (closed) throw Error('Agent is offline')
    const worker = launch('codex', cwd, onClosed, { ...env, CODEX_BIN: executable })
    writers.add(worker.stop)
    void worker.closed.then(() => writers.delete(worker.stop))
    try {
      await initialize('codex', worker.rpc)
      return { rpc: worker.rpc, close: worker.closeInput }
    } catch (err) {
      worker.stop()
      throw err
    }
  }
  if (!acp) rpc.enqueue = (id, text, folder) => new Promise((resolve, reject) => {
    if (closed || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
        !text.trim() || text.includes('\0') || text.length > 12000) {
      return reject(Error('Invalid queue request'))
    }
    // Never use --resume. Only the existing owner should consume the message.
    // Do not log execFile errors: they include the full command and prompt.
    execFile(executable, ['queue', '--thread', id, '--message=' + text], {
      cwd: folder, env, windowsHide: true, shell: false, timeout: 10000, maxBuffer: 65536,
    }, err => err ? reject(Error('无法确认入队结果，请先查看电脑端，不要重复发送')) : resolve())
  })
  async function closeInput() {
    if (!closed) child.stdin.end()
    const timer = setTimeout(() => stop(), 2000)
    await exited
    clearTimeout(timer)
  }
  return { rpc, stop, closed: exited, closeInput }
}

// No permission escalation, terminal, filesystem or arbitrary tool callbacks.
export function denyRequest(method: string) {
  if (method === 'session/request_permission') return { result: { outcome: { outcome: 'cancelled' } } }
  if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
    return { result: { decision: 'decline' } }
  }
  return { error: { code: -32601, message: 'Unsupported client method' } }
}

export async function initialize(engine: Engine, rpc: Rpc) {
  const clientInfo = { name: 'dsh_solo_local', version: '0.0.1' }
  if (engine === 'codex') {
    const result = await rpc.request('initialize', { clientInfo, capabilities: { experimentalApi: true } })
    if (!result?.userAgent) throw Error('Invalid Codex initialize response')
    rpc.notify('initialized', {})
  } else {
    const result = await rpc.request('initialize', { protocolVersion: 1, clientInfo, clientCapabilities: {} })
    if (result?.protocolVersion !== 1) throw Error('ACP v1 required')
    if (engine === 'deepseek-harness' && (!result.agentCapabilities?.sessionCapabilities?.resume ||
        !result.agentCapabilities?.sessionCapabilities?.list)) throw Error('需要支持 ACP 会话恢复的 Harness')
    rpc.supportsClose = !!result.agentCapabilities?.sessionCapabilities?.close
  }
}
