import { spawnSync } from 'node:child_process'
import { launch, initialize, resolveExecutable, agyArgs } from './rpc.js'
import { createHost } from './host.js'
import { antigravityProjects, directory, projects, type Project } from './projects.js'
import { startPhone, stationDir } from './phone.js'

function printProjects(entries: Project[]) {
  for (const p of entries) console.log(p.title, p.cwd, p.projectId || p.desktopFolder ? '[desktop]' : '[folder]')
  if (!entries.length) console.log('没有可用的本地项目目录。可在 phone 命令后手动指定目录。')
}

async function main() {
  const [mode, engine, ...args] = process.argv.slice(2)
  if (engine === 'antigravity' && mode === 'projects' && !args.length) {
    return printProjects([...antigravityProjects().values()])
  }
  if (engine === 'antigravity' && mode === 'view' && !args.length) {
    if (process.env.DSH_AGY_PROFILE) throw Error('Agent View 仅支持默认 CLI 配置目录')
    const result = spawnSync(resolveExecutable(engine, process.env), ['agentview'], { stdio: 'inherit' })
    if (result.error || result.status !== 0) throw Error('Antigravity Agent View 退出异常')
    return
  }
  if (mode === 'login' && engine === 'antigravity') {
    const login = spawnSync(resolveExecutable(engine, process.env), [...agyArgs(process.env), '--login'],
      { stdio: 'inherit', windowsHide: true })
    if (login.error || login.status !== 0) throw Error('Antigravity login failed')
    return
  }
  const projectFlag = engine === 'codex' ? '--codex-projects' : '--antigravity-projects'
  const all = mode === 'projects' || args.includes(projectFlag)
  const write = args.includes('--write')
  const paths = args.filter(a => a !== projectFlag && a !== '--write')
  if (!['projects', 'check', 'phone'].includes(mode) ||
      (engine !== 'codex' && engine !== 'antigravity') || (mode === 'projects' && args.length) ||
      paths.some(a => a.startsWith('-')) || (mode === 'phone' && !paths.length && !all)) {
    throw Error('Usage: projects codex|antigravity | view antigravity | check codex|antigravity [dir] | phone codex|antigravity <dir...> [--codex-projects|--antigravity-projects] [--write]')
  }
  if (engine === 'antigravity' && mode === 'phone' && !write) {
    throw Error('Antigravity CLI can edit files. Select trusted directories and explicitly pass --write.')
  }
  const cwd = directory(paths[0] || '.')
  let cleanup: (() => void) | undefined
  const { rpc, stop } = launch(engine, cwd, err => {
    if (cleanup) {
      cleanup()
      console.error(err.message)
      process.exitCode = 1
    }
  })
  try {
    await initialize(engine, rpc)
    if (mode === 'projects' || mode === 'phone') {
      const shared = await projects(engine, rpc, paths, all)
      printProjects(shared)
      if (mode === 'projects') return stop()
      if (!shared.length) throw Error('No accessible projects. Pass one or more local directories.')
      const url = process.env.DSH_BRIDGE_RELAY || ''
      const stateDir = stationDir(engine, url, shared, write)
      console.log('[bridge]', write ? '允许工作区写入，部分操作可直接执行' : '只读', '共享所列目录的会话历史')
      cleanup = (await startPhone(rpc, shared[0].cwd, url, { engine, projects: shared, write, stateDir })).close
    } else {
      const host = createHost(engine, cwd, rpc, () => {}, () => {})
      const [p] = await host.listProjects!() as { id: string }[]
      await host.createSession({ projectId: p.id })
      console.log(engine + ': initialized, session created, no prompt sent')
      return stop()
    }
    const quit = () => {
      cleanup?.()
      cleanup = undefined
      stop()
    }
    process.once('SIGINT', quit)
    process.once('SIGTERM', quit)
  } catch (err) {
    stop()
    throw err
  }
}
main().catch(err => { console.error(err.message); process.exitCode = 1 })
