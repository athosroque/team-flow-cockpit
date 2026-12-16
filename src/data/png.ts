// Codec PNG mínimo em Node puro (sem dependências) para reduzir avatar.png (512x512 RGBA)
// a um thumbnail leve em `data:` URL. Só o necessário: decodifica IHDR/IDAT, desfaz os filtros
// PNG, reduz por box filter e recodifica RGBA de 8 bits com filtro 0.
import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const MAX_PNG_DIMENSION = 4096
const MAX_PNG_PIXELS = MAX_PNG_DIMENSION * MAX_PNG_DIMENSION

export interface DecodedImage {
  width: number
  height: number
  data: Uint8Array // RGBA, 4 bytes por pixel
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

export function decodePng(buffer: Buffer | Uint8Array): DecodedImage {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer)
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('not a PNG file')
  }
  let offset = 8
  let hasIhdr = false
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  let palette: Buffer | null = null
  let transparency: Buffer | null = null
  const idat: Buffer[] = []

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset)
    const type = buf.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > buf.length) break
    const chunk = buf.subarray(dataStart, dataEnd)
    if (type === 'IHDR') {
      if (chunk.length < 13) throw new Error('PNG has invalid IHDR')
      hasIhdr = true
      width = chunk.readUInt32BE(0)
      height = chunk.readUInt32BE(4)
      bitDepth = chunk[8]
      colorType = chunk[9]
      interlace = chunk[12]
    } else if (type === 'PLTE') {
      palette = Buffer.from(chunk)
    } else if (type === 'tRNS') {
      transparency = Buffer.from(chunk)
    } else if (type === 'IDAT') {
      idat.push(Buffer.from(chunk))
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (!hasIhdr) throw new Error('PNG has no IHDR')
  if (width <= 0 || height <= 0) throw new Error('PNG has invalid dimensions')
  if (
    width > MAX_PNG_DIMENSION ||
    height > MAX_PNG_DIMENSION ||
    width * height > MAX_PNG_PIXELS
  ) {
    throw new Error(`PNG dimensions exceed safe limit: ${width}x${height}`)
  }
  if (interlace !== 0) throw new Error('interlaced PNG is not supported')
  if (bitDepth !== 8 && bitDepth !== 16) throw new Error(`unsupported bit depth ${bitDepth}`)
  if (colorType === 3 && bitDepth !== 8) {
    throw new Error(`indexed PNG with bit depth ${bitDepth} is not supported`)
  }

  const bytesPerPixel =
    colorType === 6
      ? 4
      : colorType === 2
        ? 3
        : colorType === 4
          ? 2
          : colorType === 0 || colorType === 3
            ? 1
            : 0
  if (bytesPerPixel === 0) throw new Error(`unsupported color type ${colorType}`)

  let paletteEntries = 0
  if (colorType === 3) {
    if (!palette || palette.length < 3 || palette.length % 3 !== 0) {
      throw new Error('indexed PNG is missing a valid PLTE chunk')
    }
    paletteEntries = palette.length / 3
  }

  const raw = inflateSync(Buffer.concat(idat))
  const bytesPerSample = bitDepth === 16 ? 2 : 1
  const bpp = bytesPerPixel * bytesPerSample
  const stride = width * bpp
  const expected = (stride + 1) * height
  if (raw.length < expected) throw new Error('truncated PNG data')

  const out = new Uint8Array(width * height * 4)
  const prev = new Uint8Array(stride)
  const line = new Uint8Array(stride)

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1)
    const filter = raw[rowStart]
    for (let x = 0; x < stride; x++) {
      line[x] = raw[rowStart + 1 + x]
    }
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      let value = line[x]
      switch (filter) {
        case 0:
          break
        case 1:
          value = (value + a) & 0xff
          break
        case 2:
          value = (value + b) & 0xff
          break
        case 3:
          value = (value + ((a + b) >> 1)) & 0xff
          break
        case 4:
          value = (value + paeth(a, b, c)) & 0xff
          break
        default:
          throw new Error(`unknown PNG filter ${filter}`)
      }
      line[x] = value
    }

    for (let x = 0; x < width; x++) {
      const src = x * bpp
      const dst = (y * width + x) * 4
      const sample = (channel: number): number => {
        const at = src + channel * bytesPerSample
        return bitDepth === 16 ? line[at] : line[at]
      }
      if (colorType === 6) {
        out[dst] = sample(0)
        out[dst + 1] = sample(1)
        out[dst + 2] = sample(2)
        out[dst + 3] = sample(3)
      } else if (colorType === 2) {
        out[dst] = sample(0)
        out[dst + 1] = sample(1)
        out[dst + 2] = sample(2)
        out[dst + 3] = 255
      } else if (colorType === 4) {
        const g = sample(0)
        out[dst] = g
        out[dst + 1] = g
        out[dst + 2] = g
        out[dst + 3] = sample(1)
      } else if (colorType === 3) {
        const index = sample(0)
        if (!palette || index >= paletteEntries) {
          throw new Error(`PNG palette index out of range: ${index}`)
        }
        out[dst] = palette[index * 3]
        out[dst + 1] = palette[index * 3 + 1]
        out[dst + 2] = palette[index * 3 + 2]
        out[dst + 3] = transparency && index < transparency.length ? transparency[index] : 255
      } else {
        const g = sample(0)
        out[dst] = g
        out[dst + 1] = g
        out[dst + 2] = g
        out[dst + 3] = 255
      }
    }
    prev.set(line)
  }

  return { width, height, data: out }
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([length, typeBuf, data, crc])
}

export function encodePng(image: DecodedImage): Buffer {
  const { width, height, data } = image
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    Buffer.from(data.buffer, data.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1
    )
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** Reduz por média de área (box filter), preservando proporção, para o maior lado caber em `maxSize`. */
export function downscale(image: DecodedImage, maxSize: number): DecodedImage {
  const { width, height, data } = image
  const longest = Math.max(width, height)
  if (longest <= maxSize) return image
  const scale = maxSize / longest
  const targetW = Math.max(1, Math.round(width * scale))
  const targetH = Math.max(1, Math.round(height * scale))
  const out = new Uint8Array(targetW * targetH * 4)

  for (let ty = 0; ty < targetH; ty++) {
    const y0 = Math.floor((ty * height) / targetH)
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * height) / targetH))
    for (let tx = 0; tx < targetW; tx++) {
      const x0 = Math.floor((tx * width) / targetW)
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * width) / targetW))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let count = 0
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const at = (sy * width + sx) * 4
          const alpha = data[at + 3] / 255
          r += data[at] * alpha
          g += data[at + 1] * alpha
          b += data[at + 2] * alpha
          a += data[at + 3]
          count++
        }
      }
      const dst = (ty * targetW + tx) * 4
      const alphaSum = a
      const weight = alphaSum / 255
      out[dst] = weight > 0 ? Math.round(r / weight) : 0
      out[dst + 1] = weight > 0 ? Math.round(g / weight) : 0
      out[dst + 2] = weight > 0 ? Math.round(b / weight) : 0
      out[dst + 3] = count > 0 ? Math.round(alphaSum / count) : 0
    }
  }

  return { width: targetW, height: targetH, data: out }
}

/** Lê um PNG e devolve um `data:image/png;base64,...` com o maior lado em `maxSize` px. */
export function pngToDataUrl(buffer: Buffer | Uint8Array, maxSize = 64): string {
  const image = downscale(decodePng(buffer), maxSize)
  return `data:image/png;base64,${encodePng(image).toString('base64')}`
}
