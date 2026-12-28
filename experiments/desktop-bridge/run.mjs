import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const path = relative => fileURLToPath(new URL(relative, import.meta.url))
const test = process.argv[2] === 'test'
const outfile = path('../../.generated/desktop-bridge/' + (test ? 'test' : 'main') + '.cjs')
await build({
  entryPoints: [path(test ? 'bridge.test.ts' : 'main.ts')],
  outfile, platform: 'node', bundle: true, format: 'cjs', target: 'node20',
  alias: { '@dsh-solo/protocol': path('../../packages/protocol/src/index.ts') },
  external: ['ws', 'qrcode'],
})
createRequire(import.meta.url)(outfile)
