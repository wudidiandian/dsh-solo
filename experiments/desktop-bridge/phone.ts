import { randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentCore } from '../../packages/agent/src/core.js'
import { DeviceRegistry } from '../../packages/agent/src/devices.js'
import { PairingServer, pairUri } from '../../packages/agent/src/pairing.js'
import { resolvePairingKey, rotatePairingKey } from '../../packages/agent/src/e2ee.js'
import { Approvals } from './approvals.js'
import { hash, type Project } from './projects.js'
import { generateToken, resolveDeviceToken } from '../../packages/agent/src/token.js'
import { SoloRelayClient } from '../../packages/agent/src/ws-client.js'
import { makeEnvelope, type Envelope } from '../../packages/protocol/src/index.js'
import { createHost } from './host.js'
import { ImageUploads } from './images.js'
import type { Engine, Rpc } from './rpc.js'

export function allowed(action: string, data: any, images = false) {
  if (action === 'interaction.respond') return typeof data?.requestId === 'string' && typeof data.response?.approved === 'boolean'
  if (action === 'device.token.get' || action === 'device.register' || action === 'project.list') return true
  if (action === 'session.fork' || action === 'session.history' || action === 'session.interrupt' || action === 'session.rename') {
    return typeof data?.sessionId === 'string'
  }
  return action === 'session.prompt' && typeof data?.prompt === 'string' &&
    (data.prompt.trim().length > 0 || (images && data.attachments?.length > 0)) && data.prompt.length <= 32_768 &&
    (data.attachments == null || (images && Array.isArray(data.attachments))) && data.cwd == null &&
    (data.modelId == null || (data.sessionId == null && typeof data.modelId === 'string'))
}

export function stationDir(engine: Engine, url: string, shared: Project[], write: boolean, queue = false) {
  const profile = engine === 'deepseek-harness' ? process.env.DSH_HOME : engine === 'codex' ? process.env.CODEX_HOME : process.env.DSH_AGY_PROFILE
  const scope = hash([engine, profile, url, shared.map(p => p.id).sort(), write, ...(queue ? ['desktop-queue'] : [])])
  return join(homedir(), '.dsh-solo', 'desktop-bridge', engine, scope)
}

export async function startPhone(rpc: Rpc, cwd: string, relayUrl: string,
  options: { engine?: Engine, projects?: Project[], write?: boolean, queue?: boolean, stateDir?: string, embedded?: boolean, beforeConnect?: () => Promise<void>, onStatus?: () => void } = {}) {
  const { engine = 'codex', stateDir, write, projects } = options
  const url = relayUrl && new URL(relayUrl)
  if (!url || url.username || url.password || url.hash ||
      !(url.protocol === 'wss:' || (url.protocol === 'ws:' && url.hostname === '127.0.0.1'))) {
    throw Error('Set DSH_BRIDGE_RELAY to a wss:// relay URL')
  }
  const changed = () => { if (core) void core.publishSnapshot() }
  const approvals = new Approvals(changed, engine === 'deepseek-harness' ? 'DeepSeek Harness' : undefined)
  if (stateDir) mkdirSync(stateDir, { recursive: true, mode: 0o700 })
  const sync = engine === 'codex' && !!stateDir && !!rpc.openWriter
  const queue = sync && !!write && !!options.queue && !!rpc.enqueue
  let core: AgentCore
  const services = createHost(engine, cwd, rpc, changed,
    (id, text) => core.sendStreamDelta(id, 'text-delta', text), { projects, stateDir, persistent: !!stateDir, write, approvals, queue })
  // Fail before showing a QR if the provider needs login or cannot list sessions.
  await services.listSessions()
  const dir = stateDir ?? mkdtempSync(join(tmpdir(), 'dsh-solo-codex-'))
  const devices = new DeviceRegistry(dir)
  await devices.load()
  const deviceToken = stateDir ? await resolveDeviceToken(undefined, dir) : generateToken()
  const freshKey = () => randomBytes(32).toString('base64url')
  let encryptionKey = stateDir ? await resolvePairingKey(dir, deviceToken) : freshKey()
  const rotate = async () => stateDir ? rotatePairingKey(dir, core.getDeviceToken()) : freshKey()
  const client = new SoloRelayClient({
    url: relayUrl, deviceToken, encryptionKey, deviceKeys: () => devices.keys(), agentInfo: 'dsh-solo-local',
  })
  const uploads = engine === 'codex' ? new ImageUploads() : undefined
  const owner = (peer?: string) => {
    if (!peer) return ''
    const device = client.deviceIdOf(peer)
    return device ? 'device:' + device : 'peer:' + peer
  }
  const log = (message: string) => console.log('[bridge]', new Date().toLocaleTimeString(), message)
  client.on('error', () => log('中转连接出现错误，请检查网络与节点配置'))
  let lastMobileActivity = 0
  let quiet = false
  const monitor = setInterval(() => {
    if (client.isConnected() && lastMobileActivity && !quiet && Date.now() - lastMobileActivity > 35_000) {
      quiet = true
      log('中转仍在线，超过 35 秒未收到手机请求，手机可能在后台或正在重连')
    }
  }, 5000)
  monitor.unref()
  // Gate incoming operations before AgentCore can resolve URL or file attachments.
  const relay = Object.assign(new EventEmitter(), {
    send: (env: Envelope) => client.send(env),
    isConnected: () => client.isConnected(),
    deviceIdOf: (peer?: string) => client.deviceIdOf(peer),
    closeDevice: (id: string) => client.closeDevice(id),
  })
  client.on('connected', () => {
    if (client.connectedMobileCount) {
      lastMobileActivity = Date.now()
      quiet = false
      log('手机加密连接已建立')
    } else log('中转已连接，等待手机握手')
    relay.emit('connected')
    options.onStatus?.()
  })
  client.on('disconnected', () => {
    uploads?.clear()
    lastMobileActivity = 0
    quiet = false
    approvals.cancel()
    log('电脑与中转断开，正在重连')
    options.onStatus?.()
  })
  client.on('command', (env: Envelope) => {
    if (quiet) log('已恢复接收手机请求')
    quiet = false
    lastMobileActivity = Date.now()
    const { action, data } = (env.payload || {}) as { action: string, data: any }
    const reply = (payload: object) => client.send(makeEnvelope('rpc.response', payload, { reqId: env.reqId, peerId: env.peerId }))
    if (uploads && env.reqId && (action === 'file.offer' || action === 'file.chunk')) {
      try { reply({ ok: true, result: uploads.receive(owner(env.peerId), action, data) }) }
      catch (err) { reply({ ok: false, error: (err as Error).message }) }
      return
    }
    if (sync && env.reqId && (action === 'session.sync' ||
        (write && ['session.archive','session.archived','session.unarchive'].includes(action)) ||
        (queue && action === 'session.dismiss_wait') ||
        (queue && action === 'session.queue' && typeof data?.prompt === 'string' &&
          typeof data.operationId === 'string')) &&
        (action === 'session.archived' || typeof data?.sessionId === 'string')) {
      void (async () => {
        const images = action === 'session.queue' && data.attachments != null
          ? uploads!.resolve(owner(env.peerId), data.attachments) : undefined
        const result = await services.desktopAction(action, data, images?.urls)
        images?.consume()
        return result
      })().then(result => reply({ ok: true, result }),
        err => reply({ ok: false, error: err.code ? '操作未完成，请检查电脑端会话状态' : err.message }))
    } else if (allowed(action, data, !!uploads)) relay.emit('command', env)
    else client.send(makeEnvelope('rpc.response', { ok: false, error: uploads
      ? '请使用文字或手机上传的图片，模型只能在新建会话时选择。'
      : '当前仅支持文字任务，模型可在新建会话时选择。' },
      { reqId: env.reqId, peerId: env.peerId }))
  })
  core = new AgentCore(relay, {
    services, stateDir, interactions: approvals,
    resolveImages: uploads ? (peer, refs) => uploads.resolve(owner(peer), refs) : undefined,
    queueBusy: queue ? async (sessionId, prompt, operationId, images) => {
      try {
        await services.desktopAction('session.queue', { sessionId, prompt, operationId }, images)
      } catch (err: any) {
        if (err.code) throw Error('操作未完成，请检查电脑端会话状态')
        throw err
      }
    } : undefined,
    deviceToken, relayUrl, devices,
    async rotateDeviceToken(token) {
      uploads?.clear()
      approvals.cancel()
      await devices.clear()
      encryptionKey = await rotate()
      client.reconnectWithToken(token, encryptionKey)
    },
    async rotatePairingKey() {
      encryptionKey = await rotate()
      client.setEncryptionKey(encryptionKey)
      return encryptionKey
    },
    buildSnapshot: async () => ({
      hostKind: engine,
      capabilities: { 'session.create': true, 'session.interrupt': true, 'session.history': true,
        'session.fork': engine === 'codex' && !!stateDir && !!rpc.openWriter,
        'session.sync': sync, 'session.queue': queue, inlineQueue: queue, 'session.archive': sync && !!write,
        'session.delete': false, 'session.rename': engine === 'codex', 'session.setModel': false, projects: true,
        interactions: !!write, models: true, fileUpload: !!uploads, imageQueue: queue },
    }),
  })
  const pairing = new PairingServer({
    basePort: engine === 'codex' ? 8890 : 8900, maxPort: engine === 'codex' ? 8899 : 8909, getRelayUrl: () => relayUrl,
    getToken: () => core.getDeviceToken(), getEncryptionKey: () => encryptionKey,
    resetToken: () => core.resetDeviceToken(), getDevices: () => devices.list(),
    async revokeDevice(id) {
      const revoked = await core.revokeDevice(id)
      // The first pairing connection still uses the QR key. Drop it too.
      if (revoked) {
        approvals.cancel()
        encryptionKey = await rotate()
        client.reconnectWithToken(core.getDeviceToken(), encryptionKey)
      }
      return revoked
    },
    renameDevice: (id, name) => devices.rename(id, name),
  })
  // Do not let an already paired phone reconnect during a conflict check.
  if (options.beforeConnect) {
    try { await options.beforeConnect() } catch (e) { close(); throw e }
  }
  core.start()
  if (!options.embedded) pairing.start()
  client.start()
  function close() {
    uploads?.close()
    services.close()
    clearInterval(monitor)
    pairing.stop()
    core.stop()
    approvals.cancel()
    client.stop()
    if (stateDir) return
    try {
      rmSync(join(dir, 'devices.json'), { force: true })
      rmdirSync(dir)
    } catch { console.warn('Temporary device directory still exists:', dir) }
  }
  return {
    close, pairing,
    status: () => ({
      online: client.isConnected(), phones: client.connectedMobileCount,
      uri: pairUri(relayUrl, core.getDeviceToken(), encryptionKey),
    }),
    reset: () => core.resetDeviceToken(),
  }
}
