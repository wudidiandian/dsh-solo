import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { mkdir, readFile, appendFile, rm, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type AgentSnapshotPayload,
  type ApprovalRespondData,
  type CmdDispatchPayload,
  type DeviceRegisterData,
  type DeviceRevokeData,
  type Envelope,
  type FileTransferChunkData,
  type FileTransferOfferData,
  type ListDirData,
  type PromptAttachment,
  type SessionDeleteData,
  type SessionEvent,
  type SessionHistoryData,
  type SessionInterruptData,
  type SessionPromptData,
  type SessionRenameData,
  type SessionSetModelData,
  makeEnvelope,
} from '@dsh-solo/protocol'
import type { InteractionBroker } from './interactions.js'
import type { DeviceRegistry } from './devices.js'
import { inferPushPriority, summarizeEvent } from './push-level.js'
import { generateToken, writeTokenFile } from './token.js'

// ---------------------------------------------------------------------------
// Harness 侧最小接口（由 Cordis 注入的真实服务实现，测试时用 mock）
// ---------------------------------------------------------------------------

export interface ApprovalRequest {
  id: string
  sessionId?: string
  toolName: string
  summary?: string
  [key: string]: unknown
}

export interface AgentSessionLike {
  id: string
  model?: string
  setModel(modelId: string): Promise<void>
  submitPrompt(prompt: string, images?: string[]): Promise<void>
}

export interface HarnessServices {
  forkSession?(id: string): Promise<string>
  readHistory?(id: string): Promise<SessionEvent[]>
  listProjects?(): Promise<unknown[]>
  listModels(): Promise<unknown[]>
  listSessions(): Promise<unknown[]>
  createSession(opts: { cwd?: string; model?: string; projectId?: string }): Promise<AgentSessionLike>
  getSession(id: string): Promise<AgentSessionLike | null>
  /** 重命名会话（写入 session/title 事件，last-wins） */
  renameSession(id: string, title: string): Promise<void>
  /** 删除会话（dispose 持有的 agent；仅支持本插件创建的会话） */
  deleteSession(id: string): Promise<void>
  /** 中断会话当前回合（宿主 agent.cancel；宿主不支持时缺省） */
  interruptSession?(id: string): Promise<void>
  /** 会话内切换模型（宿主 sessionController.selectModel；不支持时缺省） */
  setSessionModel?(id: string, modelId: string): Promise<void>
  /** 订阅会话事件流，返回取消订阅函数 */
  onSessionEvent(cb: (sessionId: string, event: SessionEvent) => void): () => void
  /** 注册高危工具审批拦截器：resolve(true)=允许执行 */
  registerApprovalHandler(handler: (req: ApprovalRequest) => Promise<boolean>): void
}

export interface AgentCoreOptions {
  services: HarnessServices
  interactions?: InteractionBroker
  /** 手机端展开深层目录（由 workspace.ts + 白名单配置提供） */
  listDir?: (path: string) => Promise<unknown>
  /** 快照附加数据（如浅目录树扫描） */
  buildSnapshot?: () => Promise<Partial<AgentSnapshotPayload>>
  /** Directory for per-session jsonl history files; omit to keep memory-only buffering */
  historyDir?: string
  /** Relay URL surfaced to pairing surfaces (device.token.get / pairing page) */
  relayUrl?: string
  /** Resolved device token (token.ts); updated in memory by resetDeviceToken */
  deviceToken?: string
  /** State dir holding the device-token file; omit to keep resets memory-only */
  stateDir?: string
  /** 工作区白名单根目录（session.prompt 的 file 附件只允许引用这些目录内的文件） */
  workspaceRoots?: string[]
  /** Native image hosts must never fall back to desktop paths or URL fetches. */
  resolveImages?: (peer: string | undefined, refs: PromptAttachment[]) => {
    urls: string[]
    consume(): void
  }
  queueBusy?: (sessionId: string, prompt: string, operationId: string, images?: string[]) => Promise<void>
  /** Called after a token reset so the relay client reconnects with the new token */
  rotateDeviceToken?: (newToken: string) => void | Promise<void>
  /** 已配对设备注册表（device.register / list / revoke） */
  devices?: DeviceRegistry
  /** 新设备注册后轮换主配对密钥；返回新密钥（index.ts 同步更新配对页与客户端） */
  rotatePairingKey?: () => Promise<string>
}

/** Memory-only hot window; persisted/host history remains available through paging. */
const HISTORY_BUFFER_LIMIT = 800
// Keep canonical host sequence IDs above legacy counters during migration.
export const HOST_HISTORY_OFFSET = 1_000_000_000_000

/** 单文件上传上限（与 relay 默认 MaxUploadSize 对齐；relay 已先行硬校验，此处双保险） */
const MAX_UPLOAD_SIZE = 10 << 20

/** url 附件抓取上限与超时 */
const MAX_URL_FETCH_SIZE = 10 << 20
const URL_FETCH_TIMEOUT_MS = 30_000

/** 同时进行的上传传输数上限（防并发上传占满 agent 内存：4 × 10MB = 40MB 峰值） */
const MAX_CONCURRENT_TRANSFERS = 4

/** 单块传输超时：超时后丢弃整个 transfer（防半途而废的传输占内存） */
const TRANSFER_TIMEOUT_MS = 90_000

/** 一次 prompt 的附件数上限（服务端侧复核；App 端 UI 也限制） */
const MAX_ATTACHMENTS_PER_PROMPT = 3

/** 周期快照兜底重报间隔：覆盖不经本插件的会话变更（电脑端直接操作） */
const SNAPSHOT_REFRESH_MS = 60_000

/** Session id → safe file name (strip path separators and other unsafe chars) */
function historyFileName(sessionId: string): string {
  return `${sessionId.replace(/[^a-zA-Z0-9._-]/g, '_')}.jsonl`
}

/** 与 SoloRelayClient 结构兼容的最小客户端接口（便于单测注入 mock） */
export interface RelayLike {
  send(env: Envelope): void
  on(event: 'connected', cb: () => void): unknown
  on(event: 'command', cb: (env: Envelope) => void): unknown
  off?(event: 'connected' | 'command', cb: (...args: any[]) => void): unknown
  /** 连接就绪探测（可选）：周期快照重报在未连接时跳过，避免灌离线队列 */
  isConnected?(): boolean
  /** 对端关联的设备 id（设备注册表在线追踪用） */
  deviceIdOf?(peerId: string | undefined): string | null
  /** 撤销设备时立即断开其加密会话 */
  closeDevice?(deviceId: string): void
}

/**
 * AgentCore：插件核心逻辑（与 Cordis 解耦，可独立单测）。
 *
 * 职责（设计文档 §4）：
 * 1. 连接建立后上报 HostSnapshot（模型 + 会话 + 目录树）
 * 2. 会话事件流打上会话内单调递增 seqId 推给 relay
 * 3. 拦截高危工具审批，挂起等待手机端决定
 * 4. 处理手机端远程指令：发消息 / 审批响应 / 展开目录
 */
export class AgentCore {
  private seq = 0
  private reservedSeq = 0
  private sequenceReady = false

  // Reserve ranges before publishing; restart/crash may leave gaps, never reuse IDs.
  private nextSequence(): number {
    const dir = this.opts.historyDir
    if (!this.sequenceReady) {
      if (dir && existsSync(dir)) {
        const counter = join(dir, '.sequence')
        if (existsSync(counter)) this.seq = Number(readFileSync(counter, 'utf8')) || 0
        for (const name of readdirSync(dir).filter(n => n.endsWith('.jsonl'))) {
          for (const line of readFileSync(join(dir, name), 'utf8').split('\n')) {
            try { this.seq = Math.max(this.seq, Number(JSON.parse(line).seqId) || 0) } catch { /* partial line */ }
          }
        }
      }
      this.sequenceReady = true
    }
    if (dir && this.seq >= this.reservedSeq) {
      mkdirSync(dir, { recursive: true })
      const reserved = this.seq + 1024
      writeFileSync(join(dir, '.sequence.next'), String(reserved))
      renameSync(join(dir, '.sequence.next'), join(dir, '.sequence'))
      this.reservedSeq = reserved
    }
    return ++this.seq
  }
  private readonly pendingApprovals = new Map<string, (approved: boolean) => void>()
  private readonly unsubscribes: Array<() => void> = []
  private started = false
  private stopped = false
  private generation = 0
  private snapshotRequest = 0
  /** 周期快照兜底定时器（start 创建，stop 清理） */
  private snapshotTimer: ReturnType<typeof setInterval> | null = null
  private streamTimer: ReturnType<typeof setTimeout> | null = null
  private readonly streamPending = new Map<string, { text: string; reasoning: string }>()

  private clearStreams(): void {
    if (this.streamTimer) clearTimeout(this.streamTimer)
    this.streamTimer = null
    this.streamPending.clear()
  }

  private flushStream(sessionId: string): void {
    const pending = this.streamPending.get(sessionId)
    this.streamPending.delete(sessionId)
    if (!pending || this.stopped || !this.client.isConnected?.()) return
    for (const [kind, text] of [['reasoning-delta', pending.reasoning], ['text-delta', pending.text]] as const) {
      if (text) this.client.send(makeEnvelope('session.stream', { kind, text }, { sessionId }))
    }
  }
  /** Per-session event buffer for history replay (capped at HISTORY_BUFFER_LIMIT) */
  private readonly historyBuffers = new Map<string, SessionEvent[]>()
  /** Per-session promise chain serializing jsonl appends (keeps on-disk order) */
  private readonly historyWriteChains = new Map<string, Promise<void>>()
  /** Lazily-created mkdir promise for historyDir (reset on failure so writes can retry) */
  private historyDirReady?: Promise<void>
  /** Current device token (starts from opts, replaced on reset) */
  private currentToken: string

  /** 进行中的文件上传（transferId → 状态）；内存组装，收齐后一次性落盘 */
  private readonly transfers = new Map<
    string,
    {
      name: string
      size: number
      mime?: string
      chunks: number
      received: Map<number, Buffer>
      timer: ReturnType<typeof setTimeout>
    }
  >()

  constructor(
    private readonly client: RelayLike,
    private readonly opts: AgentCoreOptions,
  ) {
    this.currentToken = opts.deviceToken ?? ''
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.stopped = false
    const generation = ++this.generation

    const onConnected = () => {
      if (this.started && this.generation === generation) void this.publishSnapshot()
    }
    const onCommand = (env: Envelope) => {
      if (this.started && this.generation === generation) void this.handleCommand(env)
    }
    this.client.on('connected', onConnected)
    this.client.on('command', onCommand)
    this.unsubscribes.push(() => {
      this.client.off?.('connected', onConnected)
      this.client.off?.('command', onCommand)
    })
    this.unsubscribes.push(
      this.opts.services.onSessionEvent((sessionId, event) => this.forwardEvent(sessionId, event)),
    )
    this.opts.services.registerApprovalHandler((req) => this.interceptApproval(req))
    // 周期快照兜底（2026-10-28）：会话在电脑端直接创建/删除/重命名时不会经过
    // 本插件的 services 路径，App 端重连会拿到 relay 缓存的陈旧快照。每 60s
    // 重报一次（未连接时跳过，避免灌离线队列；重连时 connected 回调也会发最新）。
    this.snapshotTimer = setInterval(() => {
      if (this.client.isConnected?.()) void this.publishSnapshot()
    }, SNAPSHOT_REFRESH_MS)
  }

  stop(): void {
    this.stopped = true
    this.clearStreams()
    this.generation++
    this.snapshotRequest++
    if (this.snapshotTimer) {
      clearInterval(this.snapshotTimer)
      this.snapshotTimer = null
    }
    for (const unsub of this.unsubscribes.splice(0)) {
      try {
        unsub()
      } catch {
        /* 忽略取消订阅异常 */
      }
    }
    // 未决审批一律拒绝，避免 Harness 侧永久挂起
    for (const resolve of this.pendingApprovals.values()) resolve(false)
    this.pendingApprovals.clear()
    // 丢弃未完成的文件上传，释放内存与定时器
    this.dropAllTransfers()
    this.started = false
  }

  /** 当前待审批数量（观测用） */
  get pendingApprovalCount(): number {
    return this.pendingApprovals.size
  }

  /** 下一个将分配的 seqId（观测/测试用） */
  get nextSeq(): number {
    return this.seq + 1
  }

  /** 当前设备令牌（配对页 / device.token.get 用） */
  getDeviceToken(): string {
    return this.currentToken
  }

  /** 重置设备令牌：重新生成、持久化、并触发 relay 客户端换 token 重连 */
  async resetDeviceToken(): Promise<string> {
    const token = generateToken()
    if (this.opts.stateDir) {
      await writeTokenFile(this.opts.stateDir, token)
    }
    this.currentToken = token
    await this.opts.rotateDeviceToken?.(token)
    return token
  }

  /** 撤销单台设备：删除设备密钥并立即断开其加密会话（配对页 / device.revoke 共用） */
  async revokeDevice(deviceId: string): Promise<boolean> {
    if (!this.opts.devices) return false
    const revoked = await this.opts.devices.revoke(deviceId)
    if (revoked) this.client.closeDevice?.(deviceId)
    return revoked
  }

  // -------------------------------------------------------------------------

  /**
   * 构建并上报 HostSnapshot。连接建立时自动调用；也可在模型目录等异步资源
   * 就绪后由外部（index.ts bootstrap）再次调用，把补全后的快照重推给 App。
   */
  async publishSnapshot(): Promise<void> {
    if (this.stopped) return
    const request = ++this.snapshotRequest
    try {
      const [models, sessions, extra] = await Promise.all([
        this.opts.services.listModels().catch(() => []),
        // A failed read must never erase the phone's last valid session list.
        this.opts.services.listSessions(),
        this.opts.buildSnapshot?.().catch(() => ({})) ?? Promise.resolve({}),
      ])
      if (this.stopped || request !== this.snapshotRequest) return
      this.client.send(
        makeEnvelope('agent.snapshot', {
          models,
          sessions,
          ...extra,
          pendingInteractions: this.opts.interactions?.snapshot(),
          timestamp: Date.now(),
        } satisfies AgentSnapshotPayload),
      )
    } catch (err) {
      console.error('[dsh-solo-agent] publish snapshot failed:', err)
    }
  }

  /**
   * 逐字流帧下发（2026-10-28）：宿主 agent/assistant-stream 的 text-delta /
   * reasoning-delta 合并转发。瞬时帧——仅在已连接时发送（断线期间的 delta
   * 无意义，durable 的 assistant/message 会在回合结束时补全），不入离线队列。
   */
  sendStreamDelta(sessionId: string, kind: 'text-delta' | 'reasoning-delta' | 'end', text?: string): void {
    if (this.stopped || !this.client.isConnected?.()) return
    if (kind === 'end') {
      this.flushStream(sessionId)
      this.client.send(makeEnvelope('session.stream', { kind }, { sessionId }))
      return
    }
    if (!text) return
    const pending = this.streamPending.get(sessionId) ?? { text: '', reasoning: '' }
    this.streamPending.set(sessionId, pending)
    if (kind === 'text-delta') pending.text += text
    else pending.reasoning += text
    // Coalesce token-sized host events before encrypting: at most ~16 frames/s per
    // active stream instead of hundreds. Bound accumulated plaintext as well.
    if (pending.text.length + pending.reasoning.length >= 32_768) this.flushStream(sessionId)
    if (!this.streamTimer) this.streamTimer = setTimeout(() => {
      this.streamTimer = null
      for (const sid of this.streamPending.keys()) this.flushStream(sid)
    }, 64)
  }

  private forwardEvent(sessionId: string, event: SessionEvent): void {
    if (this.stopped) return
    // Pending deltas must precede the durable message/turn completion, otherwise
    // a late timer resurrects the typing cursor after the full reply arrived.
    this.flushStream(sessionId)
    const hostSeq = (event as { seq?: unknown }).seq
    const canonical = !!this.opts.services.readHistory && Number.isSafeInteger(hostSeq) && Number(hostSeq) >= 0
    const seqId = canonical ? HOST_HISTORY_OFFSET + Number(hostSeq) + 1 : this.nextSequence()
    if (canonical) event = { ...event, seqId, historyEpoch: 'host-v1' }
    this.recordHistory(sessionId, event, seqId)
    const pushLevel = inferPushPriority(event)
    this.client.send(
      makeEnvelope('session.event', event, {
        sessionId,
        seqId,
        pushLevel,
        pushSummary: pushLevel === 'none' ? undefined : summarizeEvent(event),
      }),
    )
  }

  /** Record an event into the per-session memory buffer and append it to the disk jsonl */
  private recordHistory(sessionId: string, event: SessionEvent, seqId: number): void {
    // Embed seqId so the App can dedupe / merge history against live events
    const stored: SessionEvent = { ...event, seqId }
    let buf = this.historyBuffers.get(sessionId)
    if (!buf) {
      buf = []
      this.historyBuffers.set(sessionId, buf)
    }
    buf.push(stored)
    if (buf.length > HISTORY_BUFFER_LIMIT) {
      buf.splice(0, buf.length - HISTORY_BUFFER_LIMIT)
    }

    const dir = this.opts.historyDir
    if (!dir) return
    const file = join(dir, historyFileName(sessionId))
    const prev = this.historyWriteChains.get(sessionId) ?? Promise.resolve()
    // Fire-and-forget: never block forwardEvent, failures only logged
    const next = prev
      .then(async () => {
        await this.ensureHistoryDir()
        await appendFile(file, `${JSON.stringify(stored)}\n`, 'utf8')
      })
      .catch((err) => {
        console.error('[dsh-solo-agent] persist session history failed:', err)
      })
    this.historyWriteChains.set(sessionId, next)
  }

  /** mkdir -p the history dir once (recursive mkdir is idempotent; retried after failure) */
  private ensureHistoryDir(): Promise<void> {
    const dir = this.opts.historyDir
    if (!dir) return Promise.resolve()
    this.historyDirReady ??= mkdir(dir, { recursive: true }).then(
      () => undefined,
      (err) => {
        this.historyDirReady = undefined
        throw err
      },
    )
    return this.historyDirReady
  }

  /** Parse a history jsonl file into events, skipping corrupted lines */
  private async readHistoryFile(sessionId: string): Promise<SessionEvent[] | null> {
    const dir = this.opts.historyDir
    if (!dir) return null
    const file = join(dir, historyFileName(sessionId))
    let raw: string
    try {
      raw = await readFile(file, 'utf8')
    } catch (err) {
      // Missing file = session without persisted history; other errors are logged
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        console.error('[dsh-solo-agent] read session history failed:', err)
      }
      return null
    }
    const events: SessionEvent[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (parsed && typeof parsed === 'object') events.push(parsed as SessionEvent)
      } catch {
        // Skip corrupted lines (e.g. half-written lines from an interrupted append)
      }
    }
    return events
  }

  /**
   * Load session history.
   * Prefer authoritative host history, then the complete disk log. The hot
   * memory window is only a fallback when persistence is unavailable.
   */
  private async loadHistory(sessionId: string, sinceSeqId?: number): Promise<SessionEvent[]> {
    await this.historyWriteChains.get(sessionId)
    const source = this.opts.services.readHistory
      ? await this.opts.services.readHistory(sessionId)
      : (await this.readHistoryFile(sessionId)) ?? this.historyBuffers.get(sessionId) ?? []
    const unique = new Map<number, SessionEvent>()
    for (const event of source) if (typeof event.seqId === 'number') unique.set(event.seqId, event)
    return [...unique.values()].sort((a, b) => Number(a.seqId) - Number(b.seqId))
      .filter(e => sinceSeqId === undefined || Number(e.seqId) > sinceSeqId)
  }

  /** Drop the in-memory buffer and delete the on-disk jsonl for a session */
  private clearHistory(sessionId: string): void {
    this.historyBuffers.delete(sessionId)
    const dir = this.opts.historyDir
    if (!dir) return
    const file = join(dir, historyFileName(sessionId))
    const prev = this.historyWriteChains.get(sessionId) ?? Promise.resolve()
    // Serialize the rm after any queued appends so a pending write cannot resurrect the file
    const next = prev
      .then(() => rm(file, { force: true }))
      .catch((err) => {
        console.error('[dsh-solo-agent] remove session history failed:', err)
      })
    this.historyWriteChains.set(sessionId, next)
  }

  private interceptApproval(req: ApprovalRequest): Promise<boolean> {
    if (this.stopped) return Promise.resolve(false)
    this.nextSequence()
    this.client.send(
      makeEnvelope('session.event', { kind: 'approval_request', approvalId: req.id, ...req }, {
        sessionId: req.sessionId,
        seqId: this.seq,
        pushLevel: 'high',
        pushSummary: `⚠️ 待审批: [${req.toolName}] ${req.summary ?? ''}`.trim(),
      }),
    )
    return new Promise<boolean>((resolve) => {
      this.pendingApprovals.set(req.id, resolve)
    })
  }

  private async handleCommand(env: Envelope): Promise<void> {
    if (this.stopped) return
    const generation = this.generation
    const isActive = () => !this.stopped && generation === this.generation
    const payload = env.payload as CmdDispatchPayload | undefined
    if (!payload || typeof payload.action !== 'string') return
    // 已注册设备的在线追踪（节流落盘在注册表内）
    const deviceId = this.client.deviceIdOf?.(env.peerId)
    if (deviceId && this.opts.devices) void this.opts.devices.touch(deviceId)
    const respond = (ok: boolean, result?: unknown, error?: string, errorCode?: 'CODEX_THREAD_BUSY') => {
      if (env.reqId && isActive()) {
        this.client.send(makeEnvelope('rpc.response', { ok, result, error, ...(errorCode && { errorCode }) }, { reqId: env.reqId, peerId: env.peerId }))
      }
    }

    try {
      switch (payload.action) {
        case 'project.list':
          if (!this.opts.services.listProjects) throw new Error('Project selection requires a newer desktop plugin')
          respond(true, await this.opts.services.listProjects())
          break
        case 'session.fork': {
          const id = (payload.data as { sessionId?: string })?.sessionId
          if (!id || typeof id !== 'string' || !this.opts.services.forkSession) throw Error('Session fork unavailable')
          respond(true, { sessionId: await this.opts.services.forkSession(id) })
          break
        }
        case 'session.prompt': {
          const data = payload.data as SessionPromptData
          if (data.sessionId && data.projectId) throw new Error('Select a project when creating a new session; existing sessions cannot be moved')
          const images = data.attachments != null ? this.opts.resolveImages?.(env.peerId, data.attachments) : undefined
          let session: AgentSessionLike | null = null
          if (data.sessionId) {
            try {
              session = await this.opts.services.getSession(data.sessionId)
            } catch (err: any) {
              // Only a confirmed writer conflict BEFORE submitting can be handed off.
              // Never resubmit on a timeout, lost acknowledgement or turn failure.
              if (err.code !== 'CODEX_THREAD_BUSY' || !this.opts.queueBusy ||
                  !data.handoffId || (data.attachments?.length && (!images || !data.supportsImageQueue))) throw err
              if (!isActive()) return
              await this.opts.queueBusy(data.sessionId, data.prompt, data.handoffId, images?.urls)
              images?.consume()
              respond(true, { sessionId: data.sessionId, queued: true })
              break
            }
          }
          if (!isActive()) return
          if (!session) {
            session = await this.opts.services.createSession({ cwd: data.cwd, model: data.modelId, projectId: data.projectId })
          }
          if (!isActive()) return
          if (data.modelId && session.model !== data.modelId) {
            await session.setModel(data.modelId)
          }
          // 附件解析（upload/file 校验路径、url 抓取落盘），失败整体报错
          if (images) {
            if (!isActive()) return
            await session.submitPrompt(data.prompt, images.urls)
            images.consume()
          } else {
            const attachNote = await this.resolveAttachments(data.attachments)
            if (!isActive()) return
            await session.submitPrompt(attachNote ? `${data.prompt}\n\n${attachNote}` : data.prompt)
          }
          respond(true, { sessionId: session.id })
          break
        }
        case 'file.offer': {
          const original = payload.data as FileTransferOfferData
          const data = { ...original, transferId: env.peerId ? `${env.peerId}:${original.transferId}` : original.transferId }
          respond(true, this.admitTransfer(data))
          break
        }
        case 'file.chunk': {
          const original = payload.data as FileTransferChunkData
          const data = { ...original, transferId: env.peerId ? `${env.peerId}:${original.transferId}` : original.transferId }
          const done = await this.receiveChunk(data)
          respond(true, done)
          break
        }
        case 'interaction.respond': {
          if (!this.opts.interactions) throw new Error('Interaction bridge unavailable')
          const data = payload.data as { requestId: unknown; response: unknown }
          this.opts.interactions.respond(env.sessionId, data?.requestId, data?.response)
          respond(true)
          break
        }
        case 'approval.respond': {
          const data = payload.data as ApprovalRespondData
          const resolve = this.pendingApprovals.get(data.approvalId)
          if (!resolve) throw new Error(`unknown approvalId: ${data.approvalId}`)
          this.pendingApprovals.delete(data.approvalId)
          resolve(data.approved)
          respond(true)
          break
        }
        case 'fs.list_dir': {
          const data = payload.data as ListDirData
          if (!this.opts.listDir) throw new Error('listDir not configured')
          respond(true, await this.opts.listDir(data.path))
          break
        }
        case 'session.rename': {
          const data = payload.data as SessionRenameData
          await this.opts.services.renameSession(data.sessionId, data.title)
          respond(true, { sessionId: data.sessionId, title: data.title })
          break
        }
        case 'session.delete': {
          const data = payload.data as SessionDeleteData
          await this.opts.services.deleteSession(data.sessionId)
          this.clearHistory(data.sessionId)
          respond(true, { sessionId: data.sessionId })
          break
        }
        case 'session.interrupt': {
          if (!this.opts.services.interruptSession) throw new Error('Interrupt requires a newer desktop plugin')
          const data = payload.data as SessionInterruptData
          await this.opts.services.interruptSession(data.sessionId)
          respond(true, { sessionId: data.sessionId })
          break
        }
        case 'session.set_model': {
          if (!this.opts.services.setSessionModel) throw new Error('Model switching requires a newer desktop plugin')
          const data = payload.data as SessionSetModelData
          await this.opts.services.setSessionModel(data.sessionId, data.modelId)
          respond(true, { sessionId: data.sessionId, model: data.modelId })
          break
        }
        case 'session.history': {
          const data = payload.data as SessionHistoryData
          const events = await this.loadHistory(data.sessionId, data.sinceSeqId)
          const before = data.beforeSeqId
          if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0)) throw new Error('Invalid history cursor')
          const eligible = before === undefined ? events : events.filter(e => Number(e.seqId) < before)
          const paged = data.limit !== undefined
          const limit = paged ? Math.max(1, Math.min(200, Math.trunc(Number(data.limit)) || 200)) : eligible.length
          const selected: SessionEvent[] = []
          let bytes = 0
          for (let i = eligible.length - 1; i >= 0 && selected.length < limit; i--) {
            const size = Buffer.byteLength(JSON.stringify(eligible[i]), 'utf8')
            if (paged && selected.length && bytes + size > 512 * 1024) break
            selected.push(eligible[i]); bytes += size
          }
          respond(true, {
            events: selected.reverse(),
            hasMore: selected.length < eligible.length,
            beforeSeqId: selected[0]?.seqId,
            historyEpoch: this.opts.services.readHistory ? 'host-v1' : 'relay-v1',
          })
          break
        }
        case 'device.token.get':
          respond(true, { token: this.getDeviceToken(), relayUrl: this.opts.relayUrl ?? '' })
          break
        case 'device.token.reset': {
          const token = await this.resetDeviceToken()
          respond(true, { token })
          break
        }
        case 'device.register': {
          if (!this.opts.devices || !this.opts.rotatePairingKey) throw new Error('Device management requires a newer desktop plugin')
          const data = payload.data as DeviceRegisterData
          const { deviceKey, created } = await this.opts.devices.register(
            String(data?.deviceId ?? ''),
            typeof data?.name === 'string' ? data.name : '',
          )
          // 新设备领取专属密钥后轮换主密钥：被撤销设备无法凭旧 QR 重新注册
          if (created) await this.opts.rotatePairingKey()
          respond(true, { deviceId: data.deviceId, deviceKey })
          break
        }
        case 'device.list':
          respond(true, { devices: this.opts.devices?.list() ?? [] })
          break
        case 'device.revoke': {
          const data = payload.data as DeviceRevokeData
          respond(true, { revoked: await this.revokeDevice(String(data?.deviceId ?? '')) })
          break
        }
        default:
          respond(false, undefined, `unknown action: ${String((payload as { action: string }).action)}`)
      }
    } catch (err) {
      // Older apps automatically queue text alone on this error. Keep the draft instead.
      if ((err as { code?: unknown })?.code === 'CODEX_THREAD_BUSY' && this.opts.resolveImages &&
          payload.action === 'session.prompt' && (payload.data as SessionPromptData)?.attachments &&
          (payload.data as SessionPromptData).supportsImageQueue !== true) {
        respond(false, undefined, 'Update the phone app to hand off images, or close this chat on the desktop and retry.')
        return
      }
      respond(false, undefined, err instanceof Error ? err.message : String(err),
        (err as { code?: unknown })?.code === 'CODEX_THREAD_BUSY' ? 'CODEX_THREAD_BUSY' : undefined)
    }
  }

  // -------------------------------------------------------------------------
  // 文件上传（file.offer / file.chunk）与 prompt 附件
  // -------------------------------------------------------------------------

  /** uploads 落盘目录：<stateDir>/uploads（未配置 stateDir 时不支持上传） */
  private uploadsDir(): string | null {
    return this.opts.stateDir ? join(this.opts.stateDir, 'uploads') : null
  }

  /** 文件名安全化：剥离路径分隔符与不可见字符，避免落盘穿越 */
  private static safeFileName(name: string): string {
    const base = (name.split(/[\\/]/).pop() ?? 'file').replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, '_')
    return base.length ? base.slice(0, 120) : 'file'
  }

  /**
   * file.offer 入口校验：大小/并发数上限（relay 已做服务端硬限制，这里双保险）。
   * 通过则注册传输并启动超时计时，返回回执给 App。
   */
  private admitTransfer(data: FileTransferOfferData): { transferId: string; received: number; chunks: number } {
    const dir = this.uploadsDir()
    if (!dir) throw new Error('uploads not supported (stateDir not configured)')
    if (!data.transferId || typeof data.transferId !== 'string') throw new Error('transferId required')
    if (!data.name || typeof data.size !== 'number' || data.size <= 0) {
      throw new Error('invalid file offer')
    }
    if (data.size > MAX_UPLOAD_SIZE) {
      throw new Error(`file too large: ${data.size} > ${MAX_UPLOAD_SIZE} bytes`)
    }
    if (!Number.isInteger(data.chunks) || data.chunks <= 0 || data.chunks > 4096) {
      throw new Error(`invalid chunk count: ${data.chunks}`)
    }
    if (this.transfers.size >= MAX_CONCURRENT_TRANSFERS) {
      throw new Error(`too many concurrent uploads (${MAX_CONCURRENT_TRANSFERS})`)
    }
    // 同 transferId 重复 offer：先清理旧状态再重开
    const existing = this.transfers.get(data.transferId)
    if (existing) {
      clearTimeout(existing.timer)
      this.transfers.delete(data.transferId)
    }
    const timer = setTimeout(() => this.dropTransfer(data.transferId), TRANSFER_TIMEOUT_MS)
    this.transfers.set(data.transferId, {
      name: data.name,
      size: data.size,
      mime: data.mime,
      chunks: data.chunks,
      received: new Map(),
      timer,
    })
    return { transferId: data.transferId, received: 0, chunks: data.chunks }
  }

  /**
   * 接收单块：存入内存缓冲；收齐后一次性写盘并返回落盘路径。
   * 返回值作为 rpc.response result 回给 App（App 据此推进进度/完成）。
   */
  private async receiveChunk(data: FileTransferChunkData): Promise<Record<string, unknown>> {
    const t = this.transfers.get(data.transferId)
    if (!t) throw new Error(`unknown or expired transfer: ${data.transferId}`)
    if (!Number.isInteger(data.index) || data.index < 0 || data.index >= t.chunks) {
      throw new Error(`chunk index out of range: ${data.index}/${t.chunks}`)
    }
    if (t.received.has(data.index)) {
      return { transferId: data.transferId, index: data.index, duplicated: true }
    }
    const buf = Buffer.from(data.data ?? '', 'base64')
    t.received.set(data.index, buf)
    let total = 0
    for (const b of t.received.values()) total += b.length
    if (total > t.size + 64 * 1024) {
      this.dropTransfer(data.transferId)
      throw new Error('received bytes exceed declared size')
    }

    if (t.received.size < t.chunks) {
      return { transferId: data.transferId, index: data.index, received: t.received.size, chunks: t.chunks }
    }

    // 收齐：按序拼接 → 写盘 → 清理
    const parts: Buffer[] = []
    for (let i = 0; i < t.chunks; i++) parts.push(t.received.get(i) ?? Buffer.alloc(0))
    const file = Buffer.concat(parts)
    if (file.length > MAX_UPLOAD_SIZE) {
      this.dropTransfer(data.transferId)
      throw new Error(`assembled file too large: ${file.length}`)
    }
    const dir = this.uploadsDir()!
    await mkdir(dir, { recursive: true })
    const stamped = `${Date.now().toString(36)}-${AgentCore.safeFileName(t.name)}`
    const path = join(dir, stamped)
    await writeFile(path, file)
    this.dropTransfer(data.transferId)
    return { transferId: data.transferId, done: true, path, size: file.length, name: t.name }
  }

  /** 丢弃单个传输（超时/异常路径） */
  private dropTransfer(transferId: string): void {
    const t = this.transfers.get(transferId)
    if (!t) return
    clearTimeout(t.timer)
    this.transfers.delete(transferId)
  }

  private dropAllTransfers(): void {
    for (const id of [...this.transfers.keys()]) this.dropTransfer(id)
  }

  /**
   * 解析 prompt 附件为注入 prompt 的文本块。
   * - upload：路径必须落在 uploads 目录内（防任意读）；
   * - file：路径必须落在 workspaceRoots 内；
   * - url：agent 电脑侧抓取（≤10MB / 30s），落盘到 uploads 后引用。
   */
  private async resolveAttachments(atts?: PromptAttachment[]): Promise<string> {
    if (!atts?.length) return ''
    if (atts.length > MAX_ATTACHMENTS_PER_PROMPT) {
      throw new Error(`too many attachments: ${atts.length} > ${MAX_ATTACHMENTS_PER_PROMPT}`)
    }
    const dir = this.uploadsDir()
    const lines: string[] = ['[附件]（以下文件已就绪，可用工具读取）']
    for (const att of atts) {
      const name = (att.name ?? 'file').slice(0, 120)
      if (att.kind === 'upload' || att.kind === 'file') {
        const path = att.path ?? ''
        if (!path) throw new Error(`attachment ${name}: path required`)
        const allowed =
          att.kind === 'upload'
            ? AgentCore.pathUnder(path, this.uploadsDir() ?? '\0none')
            : (this.opts.workspaceRoots ?? []).some((root) => AgentCore.pathUnder(path, root))
        if (!allowed) throw new Error(`attachment path not allowed: ${path}`)
        await stat(path) // 不存在即抛错
        lines.push(`- ${name} → ${path}`)
        continue
      }
      if (att.kind === 'url') {
        const url = att.url ?? ''
        if (!/^https?:\/\//i.test(url)) throw new Error(`attachment ${name}: invalid url`)
        const fetched = await this.fetchToUploads(url, name)
        lines.push(`- ${name}（已从 ${url} 下载）→ ${fetched}`)
        continue
      }
      throw new Error(`unknown attachment kind: ${String((att as { kind?: string }).kind)}`)
    }
    return lines.join('\n')
  }

  /** 路径是否位于 root 之下（规范化 + 大小写不敏感，Windows 友好） */
  private static pathUnder(path: string, root: string): boolean {
    const norm = (p: string) => p.replace(/\//g, '\\').replace(/[\\/]+$/, '').toLowerCase()
    const p = norm(path)
    const r = norm(root)
    return p === r || p.startsWith(r + '\\')
  }

  /** 抓取 URL 内容到 uploads 目录（限制大小与超时），返回落盘路径 */
  private async fetchToUploads(url: string, name: string): Promise<string> {
    const dir = this.uploadsDir()
    if (!dir) throw new Error('uploads not supported (stateDir not configured)')
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), URL_FETCH_TIMEOUT_MS)
    try {
      const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow' })
      if (!res.ok) throw new Error(`fetch ${url}: HTTP ${res.status}`)
      const reader = res.body?.getReader()
      if (!reader) throw new Error(`fetch ${url}: empty body`)
      const chunks: Buffer[] = []
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > MAX_URL_FETCH_SIZE) throw new Error(`url content exceeds ${MAX_URL_FETCH_SIZE} bytes`)
        chunks.push(Buffer.from(value))
      }
      await mkdir(dir, { recursive: true })
      const ext = url.match(/\.(html?|md|txt|pdf|docx?)(?=$|[?#])/i)?.[0] ?? ''
      const path = join(dir, `${Date.now().toString(36)}-${AgentCore.safeFileName(name)}${ext}`)
      await writeFile(path, Buffer.concat(chunks))
      return path
    } finally {
      clearTimeout(timer)
    }
  }
}
