// Local Windows / macOS preview. The output includes private relay configuration.
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { PNG } from 'pngjs'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const mac = process.argv.includes('--mac-kit') || process.platform === 'darwin'
const folder = process.argv.includes('--folder')
const preview = process.argv.includes('--install-preview')
if (preview && (mac || folder || process.argv.includes('--install') || process.argv.includes('--local-runtime'))) {
  throw Error('--install-preview is a separate Windows build target')
}
if (folder && (mac || process.argv.includes('--install') || process.argv.includes('--local-runtime'))) {
  throw Error('--folder is a separate Windows build target')
}
if (!mac && process.platform !== 'win32') throw Error('Windows or macOS required')
const path = relative => fileURLToPath(new URL(relative, import.meta.url))
const folderOut = path('../../.generated/DSH-SOLO-Desktop')
const out = preview ? join(process.env.LOCALAPPDATA, 'Programs', 'DSH-SOLO', 'Desktop-Preview')
  : folder ? path('../../.generated/desktop-bridge/folder-build')
  : mac ? path('../../.generated/desktop-bridge/Mac-Preview5') : process.argv.includes('--install')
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
// iOS masks its icon at runtime. Apply one antialiased corner mask to the
// desktop master before generating the Explorer, WPF and Dock sizes.
const artwork = path('../../app/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-1024x1024@1x.png')
const desktopIcon = join(out, 'Workstation.png')
const icon = PNG.sync.read(readFileSync(artwork))
const radius = Math.min(icon.width, icon.height) * 0.23
for (let y = 0; y < radius; y++) {
  for (let x = 0; x < radius; x++) {
    const coverage = radius + 0.5 - Math.hypot(radius - x - 0.5, radius - y - 0.5)
    if (coverage >= 1) break
    for (const row of [y, icon.height - 1 - y]) {
      for (const col of [x, icon.width - 1 - x]) {
        const alpha = (row * icon.width + col) * 4 + 3
        icon.data[alpha] = Math.round(icon.data[alpha] * Math.max(0, coverage))
      }
    }
  }
}
writeFileSync(desktopIcon, PNG.sync.write(icon))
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
execFileSync(tool,[desktopIcon,ico],{windowsHide:true})
const license = process.env.NODE_DISTRIBUTION_LICENSE || join(process.execPath,'..','LICENSE')
const hash = value => createHash('sha256').update(value).digest('hex')
const licenseText = readFileSync(license)
if (!licenseText.toString().includes('Node.js')) throw Error('Supply the matching Node.js LICENSE')
writeFileSync(join(out,'NODE-LICENSE'),licenseText)
const runtime = readFileSync(process.execPath)
if (!folder) writeFileSync(join(out,'node.exe.gz'),gzipSync(runtime,{level:6}))
const files = ['control.cjs','nodes.json','Card.xaml','Desktop.xaml','Workstation.png',
  'codex.png','antigravity.png','deepseek.png','LICENSE','NOTICES.txt','NODE-LICENSE']
if (folder) {
  const dir = join(folderOut, 'runtime')
  mkdirSync(dir, {recursive:true})
  for (const name of files) copyFileSync(join(out,name),join(dir,name))
  writeFileSync(join(dir,'node.exe'),runtime)
}
const manifest = [...files.map(f => hash(readFileSync(join(out,f)))+' '+f),
  hash(runtime) + (folder ? ' node.exe' : ' node.exe.gz')].join('\n')
writeFileSync(join(out,'resources.txt'),manifest)
const localRuntime = process.argv.includes('--local-runtime')
const exe = join(folder ? folderOut : out, localRuntime ? 'DSH-SOLO-local.exe' : 'DSH-SOLO.exe')
const localSource = join(out, 'LocalRuntime.cs')
if (localRuntime) {
  // This binary is machine-specific and must not replace the distributable EXE.
  const base = path('../../.generated/desktop-bridge/local-cache')
  writeFileSync(localSource, 'static class LocalRuntime { public const string BasePath = ' + JSON.stringify(base) + '; }')
}
execFileSync(join(fw, 'csc.exe'), [
  '/nologo', '/codepage:65001', '/target:winexe', '/out:' + exe, '/optimize+',
  '/win32icon:' + ico, '/platform:x64',
  ...(folder ? ['/define:FOLDER_RUNTIME'] : [...files,'node.exe.gz'].map(name => '/resource:' + join(out,name) + ',' + name)),
  '/resource:' + join(out,'resources.txt') + ',resources.txt',
  '/lib:' + join(fw, 'WPF'),
  '/reference:PresentationFramework.dll,PresentationCore.dll,WindowsBase.dll,System.Xaml.dll,System.Web.Extensions.dll,System.Windows.Forms.dll',
  ...(localRuntime ? ['/define:LOCAL_RUNTIME', localSource] : []),
  path('Desktop.cs'),
], { stdio: 'inherit' })
console.log(exe)
