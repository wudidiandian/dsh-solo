import { open, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join, relative, isAbsolute } from 'node:path'
import { HOST_HISTORY_OFFSET } from '../../packages/agent/src/core.js'
import type { SessionEvent } from '../../packages/protocol/src/index.js'
import { hash, key, pages, type Project } from './projects.js'
import type { Rpc } from './rpc.js'
import { caption } from './images.js'

export function append(events: SessionEvent[], event: SessionEvent) {
  const seq = events.length
  const saved = { ...event, seq, seqId: HOST_HISTORY_OFFSET + seq + 1, historyEpoch: 'host-v1' }
  events.push(saved)
  return saved
}
export function message(role: 'assistant' | 'user', text: string): SessionEvent {
  return { kind: role + '/message', data: { role, source: { kind: role }, content: [{ type: 'text', text }] } }
}
export function verifyThread(thread: any, id: string, root: Project) {
  if (thread?.id !== id || !thread.cwd || key(thread.cwd) !== key(root.cwd) ||
      (thread.projectId && root.projectId && thread.projectId !== root.projectId)) {
    throw Error('Unexpected thread or project')
  }
}
function end(events: SessionEvent[], status = 'completed') {
  const reason = status === 'interrupted' ? { kind: 'aborted', reason: { kind: 'user' } }
    : status === 'failed' ? { kind: 'error', error: { message: '任务失败' } } : { kind: 'completed' }
  append(events, { kind: 'turn/end', data: { reason } })
}

// A separate app-server reconstructs an unfinished rollout as "interrupted"
// with no completion timestamp, even while the owning desktop is generating.
// Read only lifecycle markers for the latest turn in the verified local rollout.
export async function latestStatus(rpc: Rpc, info: any, turn: any) {
  if (turn.status !== 'interrupted' || turn.completedAt != null) return turn.status
  if (info.status?.type === 'active') return 'inProgress'
  if (!info.path || !/^[a-f0-9-]{36}$/i.test(info.id)) return turn.status
  try {
    const root = await realpath(join(rpc.codexHome || join(homedir(), '.codex'), 'sessions'))
    const file = await realpath(info.path)
    const rel = relative(root, file)
    if (isAbsolute(rel) || rel.startsWith('..') || !basename(file).endsWith('-' + info.id + '.jsonl')) return turn.status
    const handle = await open(file, 'r')
    try {
      const { size, mtimeMs } = await handle.stat()
      const buf = Buffer.alloc(Math.min(size, 1024 * 1024))
      const { bytesRead } = await handle.read(buf, 0, buf.length, size - buf.length)
      for (const line of buf.toString('utf8', 0, bytesRead).split('\n').reverse()) {
        if (!/"(?:task_started|turn_aborted|task_complete)"/.test(line)) continue
        let event
        try { event = JSON.parse(line) } catch { continue }
        if (event.type !== 'event_msg' || event.payload?.turn_id !== turn.id) continue
        if (event.payload.type === 'turn_aborted') return 'interrupted'
        // If completion landed after the RPC snapshot, poll again for the final text.
        if (event.payload.type === 'task_complete') return 'inProgress'
        if (event.payload.type === 'task_started') break
      }
      // A very large tool response can push the start out of the bounded tail.
      if (Date.now() - mtimeMs < 30 * 60_000) return 'inProgress'
    } finally { await handle.close() }
  } catch { /* Missing or inaccessible local history. Keep the RPC status. */ }
  return turn.status
}

export type HistoryPrefix = { id: string, digest: string, length: number, events: SessionEvent[] }

export async function codexHistory(rpc: Rpc, id: string, root: Project, previous?: HistoryPrefix) {
  const read = async (includeTurns: boolean) => {
    const { thread } = await rpc.request('thread/read', { threadId: id, includeTurns })
    verifyThread(thread, id, root)
    return thread
  }
  const info = await read(false)
  let turns: AsyncIterable<any> | any[]
  let prefix: HistoryPrefix | undefined
  if (info.historyMode === 'paginated') {
    turns = pages(rpc, 'thread/turns/list', { threadId: id, limit: 20, sortDirection: 'asc', itemsView: 'full' })
    if (previous) {
      // Reuse only a verified completed prefix. Rebuild the unfinished tail on
      // every refresh. Missing/edited anchor or a large gap => full pagination.
      const { data } = await rpc.request('thread/turns/list', {
        threadId: id, limit: 3, sortDirection: 'desc', itemsView: 'full',
      })
      const index = data.findIndex((t: any) => t.id === previous.id)
      if (index >= 0 && hash(data[index]) === previous.digest) {
        prefix = previous
        turns = data.slice(0, index).reverse()
      }
    }
  } else turns = (await read(true)).turns
  const events: SessionEvent[] = prefix ? prefix.events.slice(0, prefix.length) : []
  let busy = info.status?.type === 'active'
  let last
  let anchor
  for await (const turn of turns) {
    if (last?.started && last.turn.status !== 'inProgress') {
      end(events, last.turn.status)
      if (last.turn.status === 'completed') anchor = { turn: last.turn, length: events.length }
    }
    let started = false
    for (const item of turn.items) {
      if (item.type === 'userMessage') {
        const text = item.content.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n')
        const count = item.content.filter((c: any) => c.type === 'image' || c.type === 'localImage').length
        append(events, message('user', caption(text, count) || '[非文字消息]'))
      }
      if (!started) {
        append(events, { kind: 'turn/start', data: {} })
        started = true
      }
      if (item.type === 'agentMessage' && item.text) append(events, message('assistant', item.text))
    }
    last = { turn, started }
  }
  if (last) {
    const status = await latestStatus(rpc, info, last.turn)
    if (status === 'inProgress') busy = true
    else if (last.started) end(events, status)
    if (last.started && status === 'completed') anchor = { turn: last.turn, length: events.length }
  }
  if (anchor?.turn.id && info.historyMode === 'paginated') {
    prefix = { id: anchor.turn.id, digest: hash(anchor.turn), length: anchor.length, events }
  }
  return { events, busy, prefix }
}

// ACP sends the replay as notifications before responding to session/load.
export function replay() {
  const events: SessionEvent[] = []
  let role: 'user' | 'assistant' | undefined
  let text = ''
  let messageId: string | undefined
  let active = false
  function flush() {
    if (!role || !text) return
    if (role === 'user' && active) end(events)
    append(events, message(role, text))
    if (role === 'user') {
      append(events, { kind: 'turn/start', data: {} })
      active = true
    }
    text = ''
  }
  return {
    receive(u: any) {
      if (u?.content?.type !== 'text') return
      const next = u.sessionUpdate === 'agent_message_chunk' ? 'assistant'
        : u.sessionUpdate === 'user_message_chunk' ? 'user' : undefined
      if (!next) return
      if (role !== next || messageId !== u.messageId) flush()
      role = next
      messageId = u.messageId
      text += u.content.text
    },
    finish() {
      flush()
      if (active) end(events)
      return events
    },
  }
}
