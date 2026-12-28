import { randomUUID } from 'node:crypto'
import type { PromptAttachment } from '../../packages/protocol/src/index.js'

export function codexInput(text: string, images: string[] = []) {
  return [...(text ? [{ type: 'text', text, text_elements: [] }] : []),
    ...images.map(url => ({ type: 'image', url }))]
}

export function caption(text: string, count: number) {
  return count ? ['📷'.repeat(count), text].filter(Boolean).join(' ') : text
}

const chunkSize = 256 * 1024
const maxSize = 10 * 1024 * 1024
type Upload = {
  owner: string, size: number, chunks: number, parts: Buffer[],
  expires: number, mime?: string
}

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png'
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (/^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))) return 'image/gif'
  throw Error('Unsupported image. Use JPEG, PNG, WebP or GIF.')
}

// Only encrypted uploads from this peer can become Codex inputs. The path
// returned to older clients is an opaque handle, never a filesystem path.
export class ImageUploads {
  private entries = new Map<string, Upload>()
  private timer = setInterval(() => this.prune(), 60_000).unref()

  private prune() {
    for (const [key, item] of this.entries) if (item.expires <= Date.now()) this.entries.delete(key)
  }
  clear() { this.entries.clear() }
  close() { clearInterval(this.timer); this.clear() }

  receive(owner: string, action: string, data: any) {
    this.prune()
    const id = data?.transferId
    if (!owner || typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error('Invalid upload ID')
    const key = JSON.stringify([owner, id])
    if (action === 'file.offer') {
      const { size, chunks } = data
      if (!Number.isSafeInteger(size) || size <= 0 || size > maxSize ||
          chunks !== Math.ceil(size / chunkSize)) throw Error('Invalid image size or chunks')
      const reserved = [...this.entries.values()].reduce((n, item) => n + item.size, 0)
      if (this.entries.has(key) || this.entries.size >= 24 || reserved + size > 6 * maxSize) {
        throw Error('Too many pending uploads')
      }
      this.entries.set(key, { owner, size, chunks, parts: [], expires: Date.now() + 120_000 })
      return { received: 0, chunks }
    }
    const item = this.entries.get(key)
    if (!item || action !== 'file.chunk') throw Error('Unknown or expired upload')
    const expected = Math.min(chunkSize, item.size - item.parts.length * chunkSize)
    if (data.index !== item.parts.length || typeof data.data !== 'string' ||
        data.data.length !== Math.ceil(expected / 3) * 4) throw Error('Invalid image chunk')
    const bytes = Buffer.from(data.data, 'base64')
    if (bytes.length !== expected || bytes.toString('base64') !== data.data) throw Error('Invalid image encoding')
    item.parts.push(bytes)
    item.expires = Date.now() + 120_000
    if (item.parts.length < item.chunks) return { received: item.parts.length }
    this.entries.delete(key)
    const file = Buffer.concat(item.parts)
    const path = 'image:' + randomUUID()
    this.entries.set(path, { ...item, parts: [file], mime: imageType(file), expires: Date.now() + 30 * 60_000 })
    return { done: true, size: item.size, path }
  }

  resolve(owner: string, refs: PromptAttachment[]) {
    this.prune()
    if (!owner || !Array.isArray(refs) || !refs.length || refs.length > 3) throw Error('Invalid image attachments')
    const paths = new Set<string>()
    const urls = refs.map(ref => {
      const path = ref?.path
      const item = path && this.entries.get(path)
      if (!path || !item || !item.mime || item.owner !== owner || ref.kind !== 'upload' || ref.url != null ||
          paths.has(path)) throw Error('Invalid or expired image. Select it again.')
      paths.add(path)
      return 'data:' + item.mime + ';base64,' + item.parts[0].toString('base64')
    })
    return { urls, consume: () => { for (const path of paths) this.entries.delete(path) } }
  }
}
