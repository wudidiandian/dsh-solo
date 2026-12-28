import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { get } from 'node:http'

declare const __DSH_TEST_DISCOVERY_PORT__: number
const discoveryPorts = typeof __DSH_TEST_DISCOVERY_PORT__ === 'number' ? [__DSH_TEST_DISCOVERY_PORT__]
  : Array.from({length:10}, (_,i)=>8790+i)

export const conflict = '检测到 DSH-SOLO 手机端插件，请使用插件二维码，或停用插件并重启 Harness 后刷新'
export const offline = '请先打开 DeepSeek Harness 桌面版，再刷新'
export const uncertain = '无法确认 Harness 或插件状态，请检查后刷新'

export function pluginConfigured(home: string) {
  if (!isAbsolute(home)) throw Error(uncertain)
  for (const profile of ['desktop', 'acp']) {
    const dir = join(home, 'profiles', profile)
    if (profile === 'acp' && !existsSync(join(dir, 'package.json'))) continue
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const bundles = manifest?.dsh?.profile?.bundles
    if (!Array.isArray(bundles)) throw Error(uncertain)
    if (bundles.includes('dsh-solo-agent')) return true
    for (const file of [join(dir, 'cordis.patch.yml'), join(home, 'cordis.patch.yml')]) {
      if (existsSync(file) && /^\s*(?:-\s*)?name:\s*['"]?dsh-solo-agent\b/m.test(readFileSync(file,'utf8'))) return true
    }
  }
  return false
}

// Public discovery only. Never request plugin tokens, settings or QR codes.
export function pluginAt(port: number) {
  return new Promise<boolean>((resolve, reject) => {
    const req = get({ hostname:'127.0.0.1', port, path:'/api/status', agent:false,
      signal: AbortSignal.timeout(3800) }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', chunk => {
        body += chunk
        if (body.length > 4096) req.destroy(Error(uncertain))
      })
      res.on('error', reject)
      res.on('end', () => {
        try { resolve(JSON.parse(body).service === 'dsh-solo-pairing') }
        catch { resolve(false) }
      })
    })
    req.on('error', (e: NodeJS.ErrnoException) => e.code === 'ECONNREFUSED' ? resolve(false) : reject(e))
  })
}

export type Harness = { pid: number, exe: string }
export async function checkHarness(target?: Harness) {
  if (!target || !Number.isSafeInteger(target.pid) || target.pid <= 0 || !isAbsolute(target.exe)) throw Error(offline)
  try { process.kill(target.pid, 0) } catch { throw Error(offline) }
  const exe = realpathSync(target.exe)
  if (!/^DeepSeek Harness(?:\.exe)?$/i.test(basename(exe))) throw Error(uncertain)
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  if (pluginConfigured(home) || (await Promise.all(discoveryPorts.map(pluginAt))).some(Boolean)) {
    throw Error(conflict)
  }
  return exe
}

// Same executable and entry point as the bundled dsh command. No shell
// interpolation, profile replacement, or installation into the desktop host.
export function harnessArgs(exe: string) {
  const resources = process.platform === 'darwin'
    ? join(dirname(exe), '..', 'Resources') : join(dirname(exe), 'resources')
  if (!existsSync(join(resources,'app.asar'))) throw Error('未找到 Harness 内置命令')
  return ['--expose-internals', join(resources, 'app.asar', 'dsh', 'node_modules',
    '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js'), '--profile', 'acp']
}
