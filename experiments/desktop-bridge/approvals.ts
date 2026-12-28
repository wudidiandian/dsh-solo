import { randomUUID } from 'node:crypto'
import { InteractionBroker, type Interaction } from '../../packages/agent/src/interactions.js'
import { denyRequest } from './rpc.js'

// Use the phone's existing interaction cards. No permanent permission choices.
export class Approvals extends InteractionBroker {
  private requests = new Map<string, { item: Interaction, finish: (accept: boolean) => void }>()
  constructor(private changed: () => void, private acpName = 'Antigravity CLI') {
    super({ changed, mobileAvailable: () => true })
  }
  override snapshot() { return [...this.requests.values()].map(r => r.item) }
  override respond(sessionId: string | undefined, id: unknown, response: any) {
    const request = typeof id === 'string' && this.requests.get(id)
    if (!request || request.item.sessionId !== sessionId || typeof response?.approved !== 'boolean') {
      throw Error('Approval expired or invalid')
    }
    request.finish(response.approved)
  }
  cancel(sessionId?: string) {
    for (const r of this.requests.values()) if (!sessionId || r.item.sessionId === sessionId) r.finish(false)
  }
  async ask(sessionId: string, method: string, params: any) {
    const denied = denyRequest(method)
    const acp = method === 'session/request_permission'
    const command = method === 'item/commandExecution/requestApproval'
    if ((!acp && !command && method !== 'item/fileChange/requestApproval') || this.requests.size >= 16) return denied
    const once = acp && params.options?.find((o: any) => o.kind === 'allow_once')?.optionId
    if (acp && (!once || !params.toolCall?.title)) return denied
    if (command && (!params.command || (params.availableDecisions && !params.availableDecisions.includes('accept')))) return denied
    if (!acp && !command && (!params.reason || params.grantRoot)) return denied
    const id = randomUUID()
    const details = acp ? JSON.stringify(params.toolCall.rawInput ?? params.toolCall.locations ?? '')
      : [params.cwd, params.command, params.grantRoot, params.additionalPermissions && JSON.stringify(params.additionalPermissions),
        params.networkApprovalContext && JSON.stringify(params.networkApprovalContext)].filter(Boolean).join('\n')
    const reason = acp ? params.toolCall.title : params.reason || '请求本次操作权限'
    if (details.length + reason.length > 8000) return denied
    const item: Interaction = { id, sessionId, type: 'approval', reason, details,
      toolName: acp ? this.acpName : command ? 'Codex 命令' : 'Codex 文件修改' }
    const accepted = await new Promise<boolean>(resolve => {
      const timer = setTimeout(() => finish(false), 90_000)
      const finish = (accept: boolean) => {
        clearTimeout(timer)
        this.requests.delete(id)
        resolve(accept)
        this.changed()
      }
      this.requests.set(id, { item, finish })
      this.changed()
    })
    if (!accepted) return denied
    return acp ? { result: { outcome: { outcome: 'selected', optionId: once } } } : { result: { decision: 'accept' } }
  }
}
