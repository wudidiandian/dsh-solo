import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkRoot, hash, key, pages, type Project } from './projects.js'
import { latestStatus, verifyThread } from './history.js'
import type { Rpc } from './rpc.js'
import { codexInput } from './images.js'

type Receipt = { op: string, text: string, images?: string, previous: string[], time: number, pending: boolean }
type Row = { id: string, root: Project, title: string }
export type DesktopStatus = 'waiting' | 'running' | 'unknown'

// A queue command goes to an existing Codex owner. It does not grant this
// connection the ability to approve, interrupt, or change the owner's policy.
export class CodexSync {
  private admissions = new Map<string, number>()
  private receipts = new Map<string, Receipt>()
  private checked = new Set<string>()
  private signatures = new Map<string, string>()
  private mutating = new Set<string>()
  private polls = new Map<string, Promise<void>>()
  private stopped = false
  constructor(private rpc: Rpc, private dir: string, private roots: Project[],
      private phoneCreated: (id: string) => boolean, readonly queue: boolean,
      readonly writable: boolean) {}

  stop() { this.stopped = true }
  occupied(id: string) { this.admissions.set(id, Date.now()) }
  locked(id: string) { return this.mutating.has(id) }
  private file(id: string) { return join(this.dir, 'handoff-' + hash(id) + '.json') }
  private receipt(id: string) {
    if (!this.queue) return
    if (!this.checked.has(id) && existsSync(this.file(id))) {
      const saved = JSON.parse(readFileSync(this.file(id), 'utf8'))
      if (saved?.time && Array.isArray(saved.previous)) this.receipts.set(id, saved)
    }
    this.checked.add(id)
    return this.receipts.get(id)
  }
  private save(id: string, r: Receipt) {
    const file = this.file(id)
    writeFileSync(file + '.tmp', JSON.stringify(r), { mode: 0o600 })
    renameSync(file + '.tmp', file)
    this.receipts.set(id, r)
  }
  pending(id: string) { return this.receipt(id)?.pending === true }
  dismiss(id: string) {
    const r = this.receipt(id)
    if (!r || this.locked(id) || this.status(id, false) !== 'unknown') throw Error('请先等待电脑端接收')
    this.save(id, { ...r, pending: false })
  }
  status(id: string, busy: boolean): DesktopStatus | undefined {
    if (busy) return 'running'
    const r = this.receipt(id)
    if (r?.pending) return Date.now() - r.time > 60000 ? 'unknown' : 'waiting'
  }

  private async *rows(archived: boolean) {
    const byDir = new Map(this.roots.map(p => [key(p.cwd), p]))
    for await (const row of pages(this.rpc, 'thread/list', {
      cwd: this.roots.map(p => p.cwd), limit: 100, archived, sortKey: 'updated_at',
      currentAccountOnly: true, useStateDbOnly: true,
    })) {
      const root = row.cwd && byDir.get(key(row.cwd))
      // Desktop threads can have a saved cwd but no projectId. Require the
      // exact shared root in either case, and reject any conflicting project.
      if (!root || !row.id || row.parentThreadId || row.ephemeral ||
          (root.projectId && row.projectId && row.projectId !== root.projectId)) continue
      yield { id: row.id as string, root: root as Project, busy: row.status?.type === 'active',
        title: String(row.name || row.preview || root.title).slice(0, 100) }
    }
  }
  async archived() {
    const result = []
    for await (const row of this.rows(true)) {
      if (this.phoneCreated(row.id)) result.push({id: row.id, title: row.title})
    }
    return result
  }
  private async find(id: string, archived: boolean) {
    for await (const row of this.rows(archived)) {
      if (row.id !== id) continue
      if (row.busy) throw Error('电脑端任务尚未结束')
      checkRoot(row.root)
      return row
    }
    throw Error('会话已变化或不在当前共享项目中，请刷新')
  }
  private async tail(row: Row) {
    checkRoot(row.root)
    const { thread } = await this.rpc.request('thread/read', { threadId: row.id, includeTurns: false })
    verifyThread(thread, row.id, row.root)
    let turns: any[]
    if (thread.historyMode === 'paginated') {
      const page = await this.rpc.request('thread/turns/list', {
        threadId: row.id, limit: 3, sortDirection: 'desc', itemsView: 'full',
      })
      turns = page.data
    } else {
      const full = (await this.rpc.request('thread/read', { threadId: row.id, includeTurns: true })).thread
      verifyThread(full, row.id, row.root)
      turns = full.turns.slice(-3).reverse()
    }
    if (turns.length) turns[0] = { ...turns[0], status: await latestStatus(this.rpc, thread, turns[0]) }
    const busy = thread.status?.type === 'active' || turns.some(t => t.status === 'inProgress')
    return { turns, busy }
  }
  async manage(id: string, restore: boolean) {
    if (!this.writable || !this.phoneCreated(id)) throw Error('仅可管理手机创建的会话，请先允许写入')
    if (this.locked(id) || this.pending(id)) throw Error('请等待当前任务结束')
    this.mutating.add(id)
    try {
      await this.polls.get(id)
      const row = await this.find(id, restore)
      if (!restore && (await this.tail(row)).busy) throw Error('请等待电脑端任务结束')
      if (this.stopped) throw Error('共享已停止')
      // Use a short-lived server: unarchive may load the thread.
      const worker = await this.rpc.openWriter!(() => {})
      try {
        if (this.stopped) throw Error('共享已停止')
        await worker.rpc.request(restore ? 'thread/unarchive' : 'thread/archive', { threadId: id })
        this.signatures.delete(id)
        this.admissions.delete(id)
      } finally { await worker.close() }
    } finally { this.mutating.delete(id) }
  }
  async submit(row: Row, text: string, op: string, images?: string[]) {
    const { id } = row
    if (!this.queue || !this.writable || !this.rpc.enqueue || typeof op !== 'string' || !/^[a-zA-Z0-9_-]{8,96}$/.test(op) ||
        (!text.trim() && !images?.length) || text.length > 12000 || text.includes('\0')) throw Error('无法交给电脑，请检查授权和文字长度')
    const last = this.receipt(id)
    const imageHash = images?.length ? hash(images) : undefined
    if (this.locked(id) || last?.pending || last?.op === op ||
        (last?.text === hash(text.replace(/\r\n/g, '\n').trim()) && last.images === imageHash && Date.now() - last.time < 15000)) throw Error('已提交过任务，请等待同步，勿重复发送')
    if (Date.now() - (this.admissions.get(id) ?? 0) > 120000) throw Error('请重新检查会话占用状态')
    this.mutating.add(id)
    try {
      await this.polls.get(id)
      const current = await this.find(id, false)
      if (row.root.id !== current.root.id) throw Error('会话项目已变更')
      const { turns, busy } = await this.tail(current)
      if (busy || this.stopped) throw Error('请等待电脑端空闲后重试')
      checkRoot(current.root)
      this.admissions.delete(id)
      // Write before dispatch. A lost reply or restart must not trigger another submission.
      const receipt = { op, text: hash(text.replace(/\r\n/g, '\n').trim()), images: imageHash,
        previous: turns.map(t => t.id), time: Date.now(), pending: true }
      this.save(id, receipt)
      // Reuse the running app-server. A separate CLI process is needed only
      // for older text-only clients that explicitly reject this request.
      let result
      try {
        result = await this.rpc.request('thread/queue/add', {
          threadId: id, clientUserMessageId: op, input: codexInput(text, images),
        })
      } catch (err: any) {
        if (err.code !== -32601 && err.code !== -32602) throw err
        if (!images?.length) {
          await this.rpc.enqueue(id, text, current.root.cwd)
          return
        }
        this.save(id, { ...receipt, pending: false })
        throw Error('此版本 Codex 不支持图片排队，请在电脑关闭该会话后重试或升级 Codex。')
      }
      if (!result?.queuedSubmission) throw Error('Codex 未确认消息入队，请先查看电脑端队列')
    } finally { this.mutating.delete(id) }
  }
  poll(row: Row, update: (busy: boolean) => boolean) {
    const { id } = row
    if (this.stopped || this.locked(id)) return
    const existing = this.polls.get(id)
    if (existing) return existing
    const work = this.tail(row).then(({ turns, busy }) => {
      if (this.stopped) return
      const r = this.receipt(id)
      if (r?.pending && turns.some(t => !r.previous.includes(t.id) && t.items?.some((item: any) =>
          item.type === 'userMessage' && hash(item.content.filter((c: any) => c.type === 'text')
            .map((c: any) => c.text).join('\n').replace(/\r\n/g, '\n').trim()) === r.text))) {
        this.save(id, { ...r, pending: false })
      }
      const signature = hash([busy, turns.map(t => [t.id, t.status, t.items?.length,
        t.items?.filter((i: any) => i.type === 'agentMessage').map((i: any) => i.text)])])
      if (this.signatures.get(id) !== signature) {
        if (update(busy)) this.signatures.set(id, signature)
      }
    }).finally(() => this.polls.delete(id))
    this.polls.set(id, work)
    return work
  }
}
