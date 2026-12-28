import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, normalize, parse } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import type { Engine, Rpc } from './rpc.js'

export type Project = { id: string, cwd: string, title: string, projectId?: string, desktopFolder?: boolean }
export function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32)
}
export function key(path: string) {
  const normalized = normalize(path)
  return process.platform === 'win32' ? normalized.replace(/^\\\\\?\\/, '').toLowerCase() : normalized
}
export function directory(path: string) {
  const cwd = realpathSync(path)
  if (!statSync(cwd).isDirectory()) throw Error('Expected a project directory')
  return cwd
}
export function checkRoot(p: Project) {
  if (key(directory(p.cwd)) !== key(p.cwd)) throw Error('Project directory changed, restart the bridge')
}
export function project(engine: Engine, path: string, name?: string, projectId?: string): Project {
  const cwd = directory(path)
  const title = (engine === 'codex' ? 'Codex' : engine === 'deepseek-harness' ? 'DeepSeek' : 'Antigravity CLI') + ' · ' + (name || basename(cwd))
  return { id: hash([engine, key(cwd), projectId]), title, cwd, projectId }
}

// ACP has no project/list. Only read local folder resources from the project
// registry. Do not import project grants, remote sidecars or desktop transcripts.
export function antigravityProjects(profile = process.env.DSH_AGY_PROFILE || join(homedir(), '.gemini')) {
  if (!isAbsolute(profile)) throw Error('DSH_AGY_PROFILE must be absolute')
  const dir = join(profile, 'config', 'projects')
  const roots = new Map<string, Project>()
  let files
  try {
    files = readdirSync(dir, { withFileTypes: true })
  } catch (e: any) {
    if (e.code === 'ENOENT') return roots
    throw e
  }
  for (const file of files) {
    if (!file.isFile() || !file.name.endsWith('.json')) continue
    let data
    try {
      data = JSON.parse(readFileSync(join(dir, file.name), 'utf8').replace(/^\uFEFF/, ''))
    } catch { continue }
    const resources = data?.projectResources?.resources
    if (data?.sidecar?.sidecarId || !Array.isArray(resources)) continue
    for (const resource of resources) {
      try {
        if (typeof resource?.folderUri !== 'string') continue
        const uri = new URL(resource.folderUri)
        if (uri.protocol !== 'file:' || uri.hostname || uri.search || uri.hash) continue
        const path = fileURLToPath(uri)
        if (!isAbsolute(path) || /^[\\/]{2}/.test(path)) continue
        const cwd = directory(path)
        if (cwd === parse(cwd).root || key(cwd) === key(homedir()) || /^[\\/]{2}/.test(cwd)) continue
        const name = typeof data.name === 'string' ? data.name.replace(/[\x00-\x1f\x7f]/g, '').trim() : ''
        const title = name && resources.length > 1 ? name + ' · ' + basename(cwd) : name
        roots.set(key(cwd), { ...project('antigravity', cwd, title), desktopFolder: true })
      } catch { /* Invalid URI or a local folder that no longer exists. */ }
    }
  }
  return roots
}

export async function* pages(rpc: Rpc, method: string, params: object) {
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    const r = await rpc.request(method, { ...params, cursor })
    const rows = method === 'session/list' ? r.sessions : r.data
    if (!Array.isArray(rows)) throw Error('Unexpected response from ' + method)
    yield* rows
    cursor = r.nextCursor
    if (cursor && seen.has(cursor)) throw Error('Repeated cursor for ' + method)
    if (cursor) seen.add(cursor)
  } while (cursor)
}

export async function projects(engine: Engine, rpc: Rpc, paths: string[], includeDesktop: boolean) {
  const roots = engine === 'antigravity' && includeDesktop ? antigravityProjects() : new Map<string, Project>()
  if (engine === 'codex') {
    try {
      for await (const p of pages(rpc, 'project/list', { limit: 100 })) {
        for (const root of p.roots || []) {
          if (!root.path || !isAbsolute(root.path) || !p.id) continue
          try {
            const name = p.roots.length > 1 ? p.name + ' · ' + basename(root.path) : p.name
            const entry = project(engine, root.path, name, p.id)
            roots.set(key(entry.cwd), entry)
          } catch { /* Offline or removed root. */ }
        }
      }
    } catch (e: any) {
      if (includeDesktop || e.code !== -32601) throw e
      console.warn('Codex project/list unavailable, using explicit folders only')
    }
  }
  const selected = includeDesktop ? new Map(roots) : new Map<string, Project>()
  for (const path of paths) {
    const entry = project(engine, path)
    const k = key(entry.cwd)
    selected.set(k, roots.get(k) ?? entry)
  }
  return [...selected.values()]
}
