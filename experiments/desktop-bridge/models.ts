import type { Rpc } from './rpc.js'

const modelId = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/

// Read from this exact app-server instance. The npm CLI and Desktop may
// share config.toml while supporting different model catalogs.
export async function codexModels(rpc: Rpc, cwd: string) {
  const config = (await rpc.request('config/read', { cwd, includeLayers: false })).config
  const configured = typeof config?.model === 'string' ? config.model : undefined
  const custom = !!config?.model_provider && config.model_provider !== 'openai'
  const models = new Set<string>()
  const cursors = new Set<string>()
  let preferred: string | undefined
  let cursor: string | undefined
  let configuredHidden = false
  let retry = false
  try {
    do {
      const result = await rpc.request('model/list', { limit: 100, includeHidden: false, cursor })
      if (!Array.isArray(result.data)) throw Error('Invalid Codex model list')
      for (const m of result.data) {
        const id = m?.model || m?.id
        if (typeof id !== 'string' || !modelId.test(id) || id.includes('://')) continue
        if (m.hidden) {
          if (id === configured) configuredHidden = true
          continue
        }
        models.add(id)
        if (m.isDefault) preferred = id
      }
      cursor = result.nextCursor
      if (cursor) {
        if (typeof cursor !== 'string' || cursors.has(cursor)) throw Error('Invalid Codex model cursor')
        cursors.add(cursor)
      }
    } while (cursor)
  } catch (error) {
    if (!custom) throw error
    retry = true
  }
  if (custom) {
    // The local list contains candidates, not provider entitlements. Never
    // override the provider's implicit default with the catalog's isDefault.
    retry ||= !models.size
    if (configured && !configuredHidden && modelId.test(configured) && !configured.includes('://')) {
      models.add(configured)
    }
    return { ids: [...models], preferred: undefined, retry }
  }
  if (configured && models.has(configured)) preferred = configured
  if (!preferred) throw Error('Codex 未返回可用的默认模型，请检查电脑端登录状态并重启桥接。')
  if (configured && configured !== preferred) {
    console.warn('[bridge] 当前 Codex 的可选列表中没有配置的模型，本次使用 ' + preferred)
  }
  return { ids: [...models], preferred, retry: false }
}

// Only send classified errors to the phone. Upstream messages may contain
// local paths, request bodies, credential-bearing URLs or HTTP headers.
export function turnFailure(error: any, model?: string) {
  const details = [error?.message, error?.additionalDetails, error?.code,
    JSON.stringify(error?.codexErrorInfo)].join(' ')
  if (/model_not_found|model.*(not supported|not found|does not exist|not available|unavailable)/i.test(details)) {
    const name = model && modelId.test(model) ? ' ' + model : ''
    return '当前账号或客户端无法使用模型' + name + '，请新建会话并选择其他模型。'
  }
  if (/unauthorized|invalid_api_key|authentication|\b401\b/i.test(details)) return 'Codex 身份验证失败，请在电脑上重新登录。'
  if (/usageLimitExceeded|rate_limit|quota|\b429\b/i.test(details)) return 'Codex 额度或请求频率受限，请稍后重试。'
  if (/connection|timeout|timed out|network|disconnected/i.test(details)) return '电脑连接模型服务失败，请检查电脑网络。'
  return '模型请求失败，请检查电脑端的账号、模型和网络。'
}
