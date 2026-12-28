// Local Windows / macOS preview. The output includes private relay configuration.
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const mac = process.argv.includes('--mac-kit') || process.platform === 'darwin'
if (!mac && process.platform !== 'win32') throw Error('Windows or macOS required')
const path = relative => fileURLToPath(new URL(relative, import.meta.url))
const out = mac ? path('../../.generated/desktop-bridge/Mac-Preview5') : process.argv.includes('--install')
  ? join(process.env.LOCALAPPDATA, 'Programs', 'DSH-SOLO', 'Desktop')
  : path('../../.generated/desktop-bridge/DSH-SOLO')
mkdirSync(out, { recursive: true })
const bundle = await build({
  write: false, metafile: true,
  entryPoints: [path('control.ts')], outfile: join(out, 'control.cjs'),
  platform: 'node', bundle: true, format: 'cjs', target: 'node20',
  alias: { '@dsh-solo/protocol': path('../../packages/protocol/src/index.ts') },
  external: ['bufferutil', 'utf-8-validate'],
})
writeFileSync(join(out, 'control.cjs'), bundle.outputFiles[0].contents)
const { relayUrl, relayUrlIntl } = JSON.parse(readFileSync(path('../../config/distribution.local.json'), 'utf8').replace(/^\uFEFF/, ''))
for (const raw of [relayUrl, relayUrlIntl]) {
  const url = new URL(raw)
  if (url.protocol !== 'wss:' || url.username || url.password || url.search || url.hash) throw Error('Expected public WSS endpoints')
}
writeFileSync(join(out, 'nodes.json'), JSON.stringify({ relayUrl, relayUrlIntl }))
// Use the same artwork for Explorer, the WPF window and the macOS Dock.
const artwork = path('../../app/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png')
copyFileSync(artwork, join(out, 'Workstation.png'))
const notices = [readFileSync(path('../../LICENSE'),'utf8')]
for (const name of new Set(Object.keys(bundle.metafile.inputs)
    .map(file => file.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1]).filter(Boolean))) {
  for (const file of ['LICENSE','LICENSE.md','License','LICENSE.txt']) {
    try {
      notices.push(name + '\n' + readFileSync(path('../../node_modules/'+name+'/'+file),'utf8'))
      break
    } catch (err) { if (err.code !== 'ENOENT') throw err }
  }
}
writeFileSync(join(out,'NOTICES.txt'),notices.join('\n\n'))
for (const name of ['codex.png', 'antigravity.png', 'deepseek.png', 'LICENSE']) {
  copyFileSync(path('../../app/assets/hosts/' + name), join(out, name))
}
if (mac) {
  for (const name of ['Mac.swift','build-mac.command','Info.plist']) {
    writeFileSync(join(out,name),readFileSync(path(name),'utf8').replace(/\r\n/g,'\n'),{mode:0o755})
  }
  if (process.platform === 'darwin' && !process.argv.includes('--mac-kit')) {
    execFileSync('/bin/bash',[join(out,'build-mac.command')], {cwd:out,stdio:'inherit'})
  }
  console.log(out)
  process.exit(0)
}
for (const name of ['Card.xaml', 'Desktop.xaml']) copyFileSync(path(name), join(out, name))
if (process.arch !== 'x64') throw Error('Build on Windows with x64 Node')
const ico = join(out,'Workstation.ico')
const fw = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319')
const tool = join(out, 'MakeIcon.exe')
execFileSync(join(fw,'csc.exe'), ['/nologo','/out:'+tool,'/reference:System.Drawing.dll',path('MakeIcon.cs')],{stdio:'inherit'})
execFileSync(tool,[artwork,ico],{windowsHide:true})
const license = process.env.NODE_DISTRIBUTION_LICENSE || join(process.execPath,'..','LICENSE')
const hash = value => createHash('sha256').update(value).digest('hex')
const licenseText = readFileSync(license)
if (!licenseText.toString().includes('Node.js')) throw Error('Supply the matching Node.js LICENSE')
writeFileSync(join(out,'NODE-LICENSE'),licenseText)
const runtime = readFileSync(process.execPath)
writeFileSync(join(out,'node.exe.gz'),gzipSync(runtime,{level:6}))
const files = ['control.cjs','nodes.json','Card.xaml','Desktop.xaml','Workstation.png',
  'codex.png','antigravity.png','deepseek.png','LICENSE','NOTICES.txt','NODE-LICENSE','node.exe.gz']
const manifest = files.map(f => hash(f==='node.exe.gz'?runtime:readFileSync(join(out,f)))+' '+f).join('\n')
writeFileSync(join(out,'resources.txt'),manifest)
const exe = join(out, 'DSH-SOLO.exe')
execFileSync(join(fw, 'csc.exe'), [
  '/nologo', '/codepage:65001', '/target:winexe', '/out:' + exe, '/optimize+',
  '/win32icon:' + ico, '/platform:x64',
  ...[...files,'resources.txt'].map(name => '/resource:' + join(out,name) + ',' + name),
  '/lib:' + join(fw, 'WPF'),
  '/reference:PresentationFramework.dll,PresentationCore.dll,WindowsBase.dll,System.Xaml.dll,System.Web.Extensions.dll,System.Windows.Forms.dll',
  path('Desktop.cs'),
], { stdio: 'inherit' })
console.log(exe)
