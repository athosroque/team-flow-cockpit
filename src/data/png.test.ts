// Round-trip do codec PNG mínimo usado para reduzir avatares sem dependências externas.
import { deflateSync } from 'node:zlib'
import { assert, test } from 'orca/testing'
import { decodePng, downscale, encodePng, pngToDataUrl } from './png'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i]
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([length, typeBuf, data, crc])
}

function indexedPng(options: {
  width: number
  height: number
  indices: number[]
  palette: Array<[number, number, number]>
  trns?: number[]
}): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(options.width, 0)
  ihdr.writeUInt32BE(options.height, 4)
  ihdr[8] = 8
  ihdr[9] = 3
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const plte = Buffer.from(options.palette.flat())
  const raw = Buffer.alloc((options.width + 1) * options.height)
  for (let y = 0; y < options.height; y += 1) {
    const rowStart = y * (options.width + 1)
    raw[rowStart] = 0
    for (let x = 0; x < options.width; x += 1) {
      raw[rowStart + 1 + x] = options.indices[y * options.width + x] ?? 0
    }
  }
  const chunks = [
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('PLTE', plte)
  ]
  if (options.trns) chunks.push(pngChunk('tRNS', Buffer.from(options.trns)))
  chunks.push(pngChunk('IDAT', deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(chunks)
}

function ihdrOnlyPng(width: number, height: number, colorType = 6): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = colorType
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const chunks = [PNG_SIGNATURE, pngChunk('IHDR', ihdr)]
  if (colorType === 3) chunks.push(pngChunk('PLTE', Buffer.from([1, 2, 3])))
  chunks.push(pngChunk('IDAT', deflateSync(Buffer.alloc(1))), pngChunk('IEND', Buffer.alloc(0)))
  return Buffer.concat(chunks)
}

function gradient(size: number) {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4
      data[at] = (x * 255) / size
      data[at + 1] = (y * 255) / size
      data[at + 2] = 128
      data[at + 3] = 255
    }
  }
  return { width: size, height: size, data }
}

test('encode/decode preserva as dimensões e o canto', () => {
  const image = gradient(8)
  const decoded = decodePng(encodePng(image))
  assert.equal(decoded.width, 8)
  assert.equal(decoded.height, 8)
  assert.deepEqual([...decoded.data.slice(0, 4)], [0, 0, 128, 255])
})

test('downscale reduz para o maior lado pedido', () => {
  const reduced = downscale(gradient(512), 64)
  assert.equal(reduced.width, 64)
  assert.equal(reduced.height, 64)
})

test('pngToDataUrl devolve data URL PNG', () => {
  const url = pngToDataUrl(encodePng(gradient(128)), 32)
  assert.match(url, /^data:image\/png;base64,/)
})

test('decodePng suporta PNG indexado colorType 3 com PLTE e tRNS por índice', () => {
  const png = indexedPng({
    width: 2,
    height: 2,
    indices: [0, 1, 2, 1],
    palette: [
      [255, 0, 0],
      [0, 255, 0],
      [0, 0, 255]
    ],
    trns: [10, 128]
  })
  const decoded = decodePng(png)
  assert.equal(decoded.width, 2)
  assert.equal(decoded.height, 2)
  assert.deepEqual([...decoded.data.slice(0, 4)], [255, 0, 0, 10])
  assert.deepEqual([...decoded.data.slice(4, 8)], [0, 255, 0, 128])
  // Índice sem entrada em tRNS usa alpha padrão 255.
  assert.deepEqual([...decoded.data.slice(8, 12)], [0, 0, 255, 255])
  assert.deepEqual([...decoded.data.slice(12, 16)], [0, 255, 0, 128])

  const withoutTrns = decodePng(
    indexedPng({
      width: 1,
      height: 1,
      indices: [0],
      palette: [[12, 34, 56]]
    })
  )
  assert.deepEqual([...withoutTrns.data], [12, 34, 56, 255])
})

test('decodePng rejeita PNG indexado sem PLTE válido e índice fora da paleta', () => {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(1, 0)
  ihdr.writeUInt32BE(1, 4)
  ihdr[8] = 8
  ihdr[9] = 3
  const noPalette = Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 0]))),
    pngChunk('IEND', Buffer.alloc(0))
  ])
  assert.throws(() => decodePng(noPalette), /PLTE/)

  const badIndex = indexedPng({
    width: 1,
    height: 1,
    indices: [3],
    palette: [[1, 2, 3]]
  })
  assert.throws(() => decodePng(badIndex), /palette index/)
})

test('decodePng rejeita dimensões inválidas ou acima do limite seguro antes de alocar', () => {
  assert.throws(() => decodePng(ihdrOnlyPng(0, 10)), /invalid|IHDR/)
  assert.throws(() => decodePng(ihdrOnlyPng(10, 0)), /invalid|IHDR/)
  assert.throws(() => decodePng(ihdrOnlyPng(4097, 1)), /limite|limit/)
  assert.throws(() => decodePng(ihdrOnlyPng(1, 4097)), /limite|limit/)
  assert.throws(() => decodePng(ihdrOnlyPng(4096, 4097)), /limite|limit/)
  // Dentro do limite de 4096x4096: passa na validação e falha só na falta de IDAT.
  assert.throws(() => decodePng(ihdrOnlyPng(4096, 4096)), /truncated/)
})
