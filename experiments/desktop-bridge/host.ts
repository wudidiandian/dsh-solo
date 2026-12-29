import { denyRequest } from './rpc.js'
import { append, message, codexHistory, replay, verifyThread, type HistoryPrefix } from './history.js'
import { caption, codexInput } from './images.js'
import { checkRoot, hash, key, pages, project, type Project } from './projects.js'
import { appendFileSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { CodexSync } from './codex-sync.js'
import type { Approvals } from './approvals.js'
import type { HarnessServices } from '../../packages/agent/src/core.js'
import type { SessionEvent } from '../../packages/protocol/src/index.js'
import type { Engine, Rpc, Writer } from './rpc.js'
import { codexModels, turnFailure } from './models.js'

type Turn = { id?: string, text: string, failure?: string }
type Session = {
  prefix?: HistoryPrefix
  writer?: Writer, releasing?: Promise<void>, idleTimer?: NodeJS.Timeout, revision?: number,
  root: Project, events?: SessionEvent[], loading?: Promise<void>, replay?: ReturnType<typeof replay>,
  attached?: boolean, busy?: boolean, expired?: boolean, id: string, title: string, updatedAt: number, turn?: Turn, model?: string }

export type HostOptions = { projects?: Project[], persistent?: boolean, write?: boolean, approvals?: Approvals, stateDir?: string, queue?: boolean }
type BridgeActions = {
  desktopAction(action: string, data: any, images?: string[]): Promise<unknown>
  close(): void
}
export function createHost(engine: Engine, cwd: string, rpc: Rpc, changed: () => void,
  delta: (id: string, text: string) => void, opts: HostOptions = {}): HarnessServices & BridgeActions & { forkSession(id: string): Promise<string> } {
  const dsh = engine === 'deepseek-harness'
  const acp = engine !== 'codex'
  const sessions = new Map<string, Session>()
  // Origin does not grant delete permission. Only persist opaque ID hashes.
  const origins = new Set<string>()
  const dir = opts.stateDir
  const scoped = dir && /^[0-9a-f]{32}$/.test(basename(dir)) && basename(dirname(dir)) === engine
  const profile = dsh ? process.env.DSH_HOME : acp ? process.env.DSH_AGY_PROFILE : process.env.CODEX_HOME
  const originFile = dir && (scoped ? join(dirname(dir), 'origins-' + hash(profile ?? 'default')) : join(dir, 'phone-sessions'))
  function readOrigins(file: string) {
    try {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        if (/^[0-9a-f]{32}$/.test(line)) origins.add(line)
      }
    } catch (e: any) {
      if (e.code !== 'ENOENT') console.warn('[bridge] 无法读取会话来源')
    }
  }
  if (originFile) readOrigins(originFile)
  // Preview 3 kept the IDs per pairing. Migrate only origin hashes, never credentials.
  if (dir && scoped) {
    readOrigins(join(dir, 'phone-sessions'))
    if (!profile) {
      for (const child of readdirSync(dirname(dir), { withFileTypes: true })) {
        if (child.isDirectory() && /^[0-9a-f]{32}$/.test(child.name))
          readOrigins(join(dirname(dir), child.name, 'phone-sessions'))
      }
    }
  }
  function remember(id: string) {
    const marker = hash(id)
    origins.add(marker)
    if (originFile) {
      try { appendFileSync(originFile, marker + '\n', { mode: 0o600 }) }
      catch { console.warn('[bridge] 无法保存会话来源') }
    }
  }
  // DSH ACP supports resume but does not replay events. Only expose
  // sessions created here and keep their rendered transcript in the private
  // workstation directory. Never attach arbitrary desktop histories.
  const transcript = (id: string) => dir && join(scoped ? dirname(dir) : dir,
    'acp-' + hash([profile, id]) + '.jsonl')
  function readTranscript(id: string): SessionEvent[] {
    const file = transcript(id)
    if (!file) return []
    try { return readFileSync(file,'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) }
    catch (err: any) {
      if (err.code !== 'ENOENT') throw Error('无法读取工作站历史')
      return []
    }
  }
  const label = dsh ? 'DeepSeek Harness' : acp ? 'Antigravity CLI' : 'Codex'
  const roots = opts.projects ?? [project(engine, cwd)]
  const sync = !acp && dir && opts.persistent && rpc.openWriter
    ? new CodexSync(rpc, dir, roots, id => origins.has(hash(id)), !!opts.queue, !!opts.write) : undefined
  let closed = false
  const policy = opts.write
    ? { sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user' }
    : { sandbox: 'read-only', approvalPolicy: 'never' }
  function validate(r: any, root: Project) {
    if (r?.cwd && key(r.cwd) !== key(root.cwd)) throw Error('Codex working directory mismatch')
    if (opts.write && r?.runtimeWorkspaceRoots?.some((path: string) => key(path) !== key(root.cwd))) {
      throw Error('Unexpected workspace roots')
    }
    if (r?.sandbox?.type !== (opts.write ? 'workspaceWrite' : 'readOnly') || r.sandbox.networkAccess !== false ||
        r.approvalPolicy !== policy.approvalPolicy || (opts.write && r.approvalsReviewer !== 'user')) {
      console.warn('[bridge] Codex policy:', r?.sandbox?.type, r?.sandbox?.networkAccess, r?.approvalPolicy, r?.approvalsReviewer)
      throw Error('Codex did not confirm the requested sandbox')
    }
  }
  let refreshed = 0
  let refreshing: Promise<void> | undefined
  async function refresh() {
    const incoming = new Map<string, Session>()
    const byDir = new Map(roots.map(p => [key(p.cwd), p]))
    const stream = acp ? pages(rpc, 'session/list', {}) : pages(rpc, 'thread/list', {
      cwd: roots.map(p => p.cwd), limit: 100, archived: false, sortKey: 'updated_at',
      currentAccountOnly: true, useStateDbOnly: true,
    })
    for await (const row of stream) {
      const root = row.cwd && byDir.get(key(row.cwd))
      const id = acp ? row.sessionId : row.id
      if (dsh && !origins.has(hash(id))) continue
      if (!root || !id || row.ephemeral || row.parentThreadId ||
          (root.projectId && row.projectId && root.projectId !== row.projectId)) continue
      const updatedAt = (acp ? Date.parse(row.updatedAt) : row.updatedAt * 1000) || 0
      const title = String(row.title || row.name || row.preview || root.title).slice(0, 100)
      incoming.set(id, { id, root, updatedAt, title, model: row.model, busy: row.status?.type === 'active' })
    }
    for (const [id, s] of sessions) {
      if (s.attached || s.releasing || s.loading || s.turn || s.expired || sync?.locked(id)) continue
      const fresh = incoming.get(id)
      if (!fresh || fresh.root.id !== s.root.id) sessions.delete(id)
      else {
        if (fresh.updatedAt !== s.updatedAt || s.busy) s.events = undefined
        Object.assign(s, fresh, { busy: sync ? (s.busy || fresh.busy) : fresh.busy })
      }
    }
    for (const [id, s] of incoming) if (!sessions.has(id)) sessions.set(id, s)
    refreshed = Date.now()
  }
  type Choice = { id: string, configId?: string }
  let choices: Choice[] = []
  function acpModels(result: any) {
    const config = result.configOptions?.find((c: any) => c.category === 'model' || c.id === 'model')
    const list = config?.options?.flatMap((o: any) => o.options ?? [o])
      .map((o: any) => ({ id: o.value, configId: config.id })) ??
      result.models?.availableModels?.map((m: any) => ({ id: m.modelId })) ?? []
    choices = list.filter((m: Choice) => typeof m.id === 'string' && m.id.length)
    return config?.currentValue ?? result.models?.currentModelId
  }
  async function acquire() {
    if (acp || !opts.persistent || !rpc.openWriter) return
    let owner: Session | undefined
    const writer = await rpc.openWriter(() => {
      if (!owner || owner.writer !== writer) return
      if (owner.turn) finish(owner, owner.turn, 'failed', Error('Codex disconnected'))
      else release(owner)
    })
    return {
      ...writer,
      bind(s: Session) {
        owner = s
        s.writer = writer
        writer.rpc.onEvent = (method, params) => {
          if (s.writer === writer && params?.threadId === s.id) rpc.onEvent(method, params)
        }
        writer.rpc.onRequest = async (method, params) =>
          s.writer === writer && params?.threadId === s.id && rpc.onRequest
            ? rpc.onRequest(method, params) : denyRequest(method)
        // Also release a prepared session if the phone disconnects before submit.
        s.idleTimer = setTimeout(() => { if (!s.turn) release(s) }, 15000)
        s.idleTimer.unref()
      },
    }
  }
  function release(s: Session) {
    if (acp && rpc.supportsClose && opts.persistent && s.attached && !s.turn && !s.expired) {
      // Release the per-session CLI worker, retaining saved history for Agent View.
      clearTimeout(s.idleTimer)
      s.attached = false
      s.releasing = rpc.request('session/close', { sessionId: s.id })
        .catch(() => { s.expired = true })
        .finally(() => { s.releasing = undefined })
      return
    }
    const writer = s.writer
    if (!writer) return
    clearTimeout(s.idleTimer)
    s.writer = undefined
    s.attached = false
    s.releasing = writer.close().finally(() => { s.releasing = undefined })
  }
  async function load(s: Session, resume: boolean) {
    checkRoot(s.root)
    if (dsh) {
      s.events ??= readTranscript(s.id)
      if (!resume || s.attached) return
      const result = await rpc.request('session/resume', {sessionId:s.id, cwd:s.root.cwd, mcpServers:[]})
      s.model = acpModels(result)
      s.attached = true
      return
    }
    if (acp) {
      if (s.attached) return
      s.replay = replay()
      try {
        const r = await rpc.request('session/load', { sessionId: s.id, cwd: s.root.cwd, mcpServers: [] })
        s.events = s.replay.finish()
        s.model = acpModels(r)
        s.attached = true
        changed()
      } catch (err: any) {
        if (err.code === 'ETIMEDOUT') s.expired = true
        throw err
      } finally { s.replay = undefined }
      return
    }
    if (!s.events || (resume && !s.attached)) {
      const { events, busy, prefix } = await codexHistory(rpc, s.id, s.root, s.prefix)
      s.prefix = prefix
      s.events = events
      s.busy = busy
    }
    if (!resume || s.attached || s.busy) return
    const writer = await acquire()
    try {
      const r = await (writer?.rpc ?? rpc).request('thread/resume', { threadId: s.id, cwd: s.root.cwd,
        runtimeWorkspaceRoots: [s.root.cwd], excludeTurns: true, ...policy })
      validate(r, s.root)
      verifyThread(r.thread, s.id, s.root)
      if (r.thread.status?.type === 'active') throw Error('电脑端正在执行任务')
      s.model = r.model
      s.attached = true
      writer?.bind(s)
    } catch (err: any) {
      if (err.code === 'CODEX_THREAD_BUSY') sync?.occupied(s.id)
      await writer?.close()
      throw err
    }
  }
  async function ensure(s: Session, resume: boolean) {
    while (s.loading || s.releasing) await (s.loading ?? s.releasing)
    if (sync?.locked(s.id) || (resume && sync?.pending(s.id))) throw Error('正在等待电脑端处理，请勿重复发送')
    if (s.expired && (resume || !s.events)) throw Error('会话未正常结束，请停止共享并重新启动此工作站。')
    if (!s.events || (resume && !s.attached)) {
      s.loading = load(s, resume).finally(() => { s.loading = undefined })
      await s.loading
    }
    if (resume && (s.busy || !s.attached)) throw Error('请等待电脑端任务结束后再续聊')
  }
  let catalog: ReturnType<typeof codexModels> | undefined
  let retryCatalogAt = 0
  function models() {
    if (catalog && retryCatalogAt && Date.now() >= retryCatalogAt) {
      catalog = undefined
      retryCatalogAt = 0
    }
    return catalog ??= codexModels(rpc, cwd).then(result => {
      if (result.retry) retryCatalogAt = Date.now() + 30_000
      return result
    }).catch(err => {
      catalog = undefined
      throw err
    })
  }
  let emit: (id: string, event: SessionEvent) => void = () => {}
  function requireSession(id: string) {
    const session = sessions.get(id)
    // AgentCore otherwise creates a new session when getSession returns null.
    if (!session) throw Error('Unknown bridge session')
    return session
  }
  function record(s: Session, e: SessionEvent) {
    const saved = append(s.events!, e)
    if (dsh && dir) {
      try { appendFileSync(transcript(s.id)!, JSON.stringify(saved) + '\n', {mode:0o600}) }
      catch { console.warn('[bridge] 无法保存工作站历史') }
    }
    emit(s.id, saved)
  }
  function commit(s: Session, text = s.turn?.text) {
    if (text) record(s, message('assistant', text))
    if (s.turn) s.turn.text = ''
  }
  function finish(s: Session, turn: Turn, status: string, error?: unknown) {
    if (s.turn !== turn) return
    commit(s)
    opts.approvals?.cancel(s.id)
    s.turn = undefined
    release(s)
    const reason = status === 'interrupted' ? { kind: 'aborted', reason: { kind: 'user' } }
      : status === 'completed' ? { kind: 'completed' }
      : { kind: 'error', error: { message: turn.failure ?? turnFailure(error, s.model) } }
    if (reason.error) console.warn('[bridge]', reason.error.message)
    record(s, { kind: 'turn/end', data: { reason } })
    changed()
  }
  rpc.onRequest = async (method, p) => {
    const s = sessions.get(acp ? p?.sessionId : p?.threadId)
    if (!opts.write || !opts.approvals || !s?.turn ||
        (acp ? method !== 'session/request_permission' :
          !s.turn.id || s.turn.id !== p.turnId || !method.startsWith('item/'))) return denyRequest(method)
    return opts.approvals.ask(s.id, method, p)
  }
  rpc.onEvent = (method, params) => {
    const s = sessions.get(acp ? params?.sessionId : params?.threadId)
    if (acp && s?.replay && method === 'session/update') return s.replay.receive(params.update)
    const turn = s?.turn
    if (!s || !turn) return
    let chunk: unknown
    if (acp) {
      const update = params.update
      if (method !== 'session/update' || update?.sessionUpdate !== 'agent_message_chunk' ||
          update.content?.type !== 'text') return
      chunk = update.content.text
    } else {
      const id = params.turnId ?? params.turn?.id
      if (!id || (turn.id && id !== turn.id)) return
      if (method === 'turn/started') turn.id = id
      if (method === 'error' && !params.willRetry) turn.failure = turnFailure(params.error, s.model)
      if (method === 'turn/completed') return finish(s, turn, params.turn.status, params.turn.error)
      if (method === 'item/completed' && params.item?.type === 'agentMessage') {
        return commit(s, params.item.text || turn.text)
      }
      if (method === 'item/agentMessage/delta') chunk = params.delta
    }
    if (typeof chunk === 'string' && chunk) {
      turn.text += chunk
      delta(s.id, chunk)
    }
  }
  function handle(s: Session) {
    return {
      id: s.id,
      model: s.model,
      async setModel() { throw Error('Use the desktop default model') },
      async submitPrompt(text: string, images?: string[]) {
        checkRoot(s.root)
        if (s.turn || s.busy) throw Error('This session is already running')
        if (!s.attached) throw Error('会话已释放，请重试')
        clearTimeout(s.idleTimer)
        const turn: Turn = { text: '' }
        s.turn = turn
        s.updatedAt = Date.now()
        const display = caption(text, images?.length ?? 0)
        s.title ||= label + ' · ' + display.slice(0, 42)
        record(s, message('user', display))
        record(s, { kind: 'turn/start', data: {} })
        changed()
        if (acp) {
          // ACP responds only at the end of the turn. Acknowledge the phone immediately.
          void rpc.request('session/prompt', { sessionId: s.id, prompt: [{ type: 'text', text }] })
            .then(r => finish(s, turn, r?.stopReason === 'end_turn' ? 'completed'
              : r?.stopReason === 'cancelled' ? 'interrupted' : 'failed'))
            .catch(err => {
              if (err.code === 'ETIMEDOUT') {
                // ACP deltas have no turn ID. Do not mix late output with a new prompt.
                s.expired = true
                turn.failure = '客户端长时间未响应，已请求取消。请重启桥接后再继续此会话。'
              }
              if (dsh && !turn.failure) turn.failure = 'DeepSeek 请求失败，请检查 Harness ACP 模型、凭证与网络'
              finish(s, turn, 'failed', err)
            })
          return
        }
        try {
          const r = await (s.writer?.rpc ?? rpc).request('turn/start', {
            threadId: s.id, input: codexInput(text, images),
          })
          if (!r?.turn?.id) throw Error('Missing turn ID')
          turn.id = r.turn.id
        } catch (err) {
          finish(s, turn, 'failed', err)
          throw err
        }
      },
    }
  }
  async function observe(s: Session) {
    if (!sync || s.turn || s.attached || s.releasing || s.loading || closed) return
    await sync.poll(s, busy => {
      if (s.turn || s.attached || s.loading || sessions.get(s.id) !== s) return false
      s.busy = busy
      s.events = undefined
      s.revision = Math.max(Date.now(), (s.revision ?? 0) + 1)
      changed()
      return true
    })
  }
  const watches = new Map<string, NodeJS.Timeout>()
  function watchQueue(s: Session) {
    if (closed || watches.has(s.id)) return
    const started = Date.now()
    const check = async () => {
      try { await observe(s) } catch { /* A read failure must not resend the task. */ }
      if (closed || sessions.get(s.id) !== s || (!sync?.pending(s.id) && !s.busy) ||
          Date.now() - started > (s.busy ? 1800000 : 65000)) {
        watches.delete(s.id)
        if (!closed) changed()
        return
      }
      schedule()
    }
    function schedule() {
      const timer = setTimeout(check, Date.now() - started < 15000 ? 650 : 2500)
      timer.unref()
      watches.set(s.id, timer)
    }
    schedule()
  }
  return {
    close() {
      closed = true
      sync?.stop()
      for (const timer of watches.values()) clearTimeout(timer)
      watches.clear()
    },
    async desktopAction(action, data, images) {
      if (!sync || closed) throw Error('Codex 工作站不可用')
      if (action === 'session.archived') return sync.archived()
      const id = data.sessionId
      const s = sessions.get(id)
      if (action === 'session.dismiss_wait') {
        requireSession(id)
        sync.dismiss(id)
        changed()
        return {sessionId: id}
      }
      if (action === 'session.sync') {
        const session = requireSession(id)
        await observe(session)
        return { revision: session.revision, desktop: sync.status(id, !!session.busy) }
      }
      if (s && (s.turn || s.attached || s.loading || s.releasing)) throw Error('请等待任务结束')
      if (action === 'session.queue') {
        const session = requireSession(id)
        try { await sync.submit(session, data.prompt, data.operationId, images) }
        finally {
          if (sync.pending(id)) watchQueue(session)
          changed()
        }
        return {sessionId: id, queued: true}
      }
      if (action !== 'session.archive' && action !== 'session.unarchive') throw Error('不支持的操作')
      if (action === 'session.archive') requireSession(id)
      await sync.manage(id, action === 'session.unarchive')
      if (refreshing) await refreshing.catch(() => {})
      refreshed = 0
      sessions.delete(id)
      changed()
      return {sessionId: id}
    },
    async listProjects() { return roots.map(({ id, title }) => ({ id, title })) },
    async listModels() {
      const ids = acp ? choices.map(c => c.id) : (await models()).ids
      return ids.map(id => ({ id, provider: label }))
    },
    async listSessions() {
      if (opts.persistent && Date.now() - refreshed > 25_000) {
        refreshing ??= refresh().finally(() => { refreshing = undefined })
        await refreshing
      }
      if (sync?.queue) for (const s of sessions.values()) {
        if (sync.status(s.id, false) === 'waiting') watchQueue(s)
      }
      return [...sessions.values()].filter(s => s.title).sort((a, b) => b.updatedAt - a.updatedAt)
        .map(s => ({ id: s.id, title: s.title, model: s.model, updatedAt: s.updatedAt,
          origin: origins.has(hash(s.id)) ? 'phone' : acp ? 'cli' : 'desktop',
          desktop: sync?.status(s.id, !!s.busy), desktopRevision: s.revision,
          running: !!s.turn || !!s.busy, deletable: false }))
    },
    async readHistory(id) {
      const s = requireSession(id)
      await ensure(s, false)
      if (acp && rpc.supportsClose && s.attached && !s.turn) {
        clearTimeout(s.idleTimer)
        s.idleTimer = setTimeout(() => release(s), 15000)
        s.idleTimer.unref()
      }
      return [...s.events!]
    },
    async createSession(options) {
      const root = roots.find(p => p.id === options.projectId)
      if (!root || options.cwd) throw Error('Select a shared bridge project')
      checkRoot(root)
      const cwd = root.cwd
      const available = acp ? undefined : await models()
      if (options.model != null && !(acp ? choices.some(c => c.id === options.model) : available?.ids.includes(options.model))) {
        throw Error('该模型不在当前可选列表中，请重新选择。')
      }
      let model = options.model ?? available?.preferred
      const writer = await acquire()
      try {
        const result = acp
          ? await rpc.request('session/new', { cwd, mcpServers: [] })
          : await (writer?.rpc ?? rpc).request('thread/start', { cwd, model, ...policy, runtimeWorkspaceRoots: [cwd],
            ephemeral: !opts.persistent, projectId: root.projectId })
        if (!acp) validate(result, root)
        const id = acp ? result?.sessionId : result?.thread?.id
        if (typeof id !== 'string' || !id || sessions.has(id)) throw Error('Invalid agent session ID')
        if (acp) {
          const current = acpModels(result)
          if (model && current !== model) {
            const selected = choices.find(c => c.id === model)
            if (!selected) throw Error('ACP model unavailable')
            if (selected.configId) await rpc.request('session/set_config_option', { sessionId: id, configId: selected.configId, value: model })
            else await rpc.request('session/set_model', { sessionId: id, modelId: model })
          }
          model ??= current
        } else {
          if (opts.persistent) {
            verifyThread(result.thread, id, root)
            if (result.thread.ephemeral || (root.projectId && result.thread.projectId !== root.projectId)) {
              throw Error('Codex 未确认会话已保存到选定项目，请检查桌面版本')
            }
          }
          if (model && result.model && model !== result.model) throw Error('Codex 返回的模型与选择不一致，请重新选择。')
          if (!model && typeof result.model === 'string') model = result.model
        }
        const session: Session = { id, root, title: '', model, updatedAt: Date.now(), events: [], attached: true }
        writer?.bind(session)
        remember(id)
        sessions.set(id, session)
        return handle(session)
      } catch (err) {
        await writer?.close()
        throw err
      }
    },
    async forkSession(id) {
      if (acp || !opts.persistent || !rpc.openWriter) throw Error('此工作站不支持分支')
      const s = requireSession(id)
      checkRoot(s.root)
      const { thread } = await rpc.request('thread/read', { threadId: id, includeTurns: false })
      verifyThread(thread, id, s.root)
      if (s.turn || thread.status?.type === 'active') throw Error('请等待任务结束后再创建分支')
      const writer = await rpc.openWriter(() => {})
      const cwd = s.root.cwd
      try {
        const r = await writer.rpc.request('thread/fork', { threadId: id, cwd,
          runtimeWorkspaceRoots: [cwd], ephemeral: false, excludeTurns: true, ...policy })
        validate(r, s.root)
        const fork = r.thread
        if (!fork?.id || fork.id === id || fork.forkedFromId !== id || fork.ephemeral ||
            (s.root.projectId && fork.projectId !== s.root.projectId)) throw Error('无法确认分支所属项目')
        verifyThread(fork, fork.id, s.root)
        sessions.set(fork.id, { id: fork.id, root: s.root, model: r.model,
          title: '分支 · ' + s.title, updatedAt: Date.now() })
        remember(fork.id)
        changed()
        return fork.id
      } finally { await writer.close() }
    },
    async getSession(id) {
      const s = requireSession(id)
      await ensure(s, true)
      return handle(s)
    },
    async interruptSession(id) {
      const turn = requireSession(id).turn
      if (!turn) throw Error('No active turn')
      opts.approvals?.cancel(id)
      if (acp) return rpc.notify('session/cancel', { sessionId: id })
      if (!turn.id) throw Error('Turn is starting')
      await (requireSession(id).writer?.rpc ?? rpc).request('turn/interrupt', { threadId: id, turnId: turn.id })
    },
    async renameSession(id, title) {
      const s = requireSession(id)
      const name = title.trim().slice(0, 80) || label
      if (acp) throw Error('此工作站不支持重命名')
      await rpc.request('thread/name/set', { threadId: id, name })
      s.title = name
      changed()
    },
    async deleteSession() { throw Error('Delete unavailable') },
    onSessionEvent(listener) { emit = listener; return () => { emit = () => {} } },
    registerApprovalHandler() { /* Handled by the interaction cards. */ },
  }
}
