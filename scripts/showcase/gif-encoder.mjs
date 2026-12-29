// GIF89a encoder puro em Node ESM (zero dependências npm além de node:zlib).
// Decodifica PNGs (8-bit RGB/RGBA/cinza/paleta, filtros 0-4), quantiza em paleta global
// adaptativa (median cut em histograma RGB 5-5-5), codifica LZW GIF89a e aplica delta
// cropping por sub-retângulo (disposal "keep") + deduplicação de frames idênticos.
import zlib from 'node:zlib'

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function readUInt32BE(buffer, offset) {
  return buffer.readUInt32BE(offset)
}

function paethPredictor(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

/**
 * Decodifica um PNG para RGBA 8-bit.
 * @param {Buffer|Uint8Array} input
 * @returns {{width: number, height: number, data: Uint8Array}}
 */
export function decodePng(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input)
  if (buffer.length < 8 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error('gif-encoder: assinatura PNG inválida')
  }
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  let palette = null
  let transparency = null
  const idatChunks = []
  while (offset + 8 <= buffer.length) {
    const length = readUInt32BE(buffer, offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > buffer.length) throw new Error('gif-encoder: PNG truncado')
    const data = buffer.subarray(dataStart, dataEnd)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      interlace = data[12]
    } else if (type === 'PLTE') {
      palette = Buffer.from(data)
    } else if (type === 'tRNS') {
      transparency = Buffer.from(data)
    } else if (type === 'IDAT') {
      idatChunks.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }
  if (width <= 0 || height <= 0) throw new Error('gif-encoder: PNG sem IHDR válido')
  if (interlace !== 0) throw new Error('gif-encoder: PNG interlaced não suportado')
  if (bitDepth !== 8) throw new Error(`gif-encoder: PNG bit depth ${bitDepth} não suportado (use 8)`)
  const channelsByType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
  const channels = channelsByType[colorType]
  if (!channels) throw new Error(`gif-encoder: PNG color type ${colorType} não suportado`)
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks))
  const stride = width * channels
  const expected = height * (stride + 1)
  if (inflated.length < expected) {
    throw new Error(`gif-encoder: PNG IDAT curto (${inflated.length} < ${expected})`)
  }
  const raw = new Uint8Array(height * stride)
  let prev = new Uint8Array(stride)
  let curr = new Uint8Array(stride)
  let sourceOffset = 0
  for (let y = 0; y < height; y += 1) {
    const filter = inflated[sourceOffset]
    sourceOffset += 1
    for (let x = 0; x < stride; x += 1) {
      const rawByte = inflated[sourceOffset + x]
      const left = x >= channels ? curr[x - channels] : 0
      const up = prev[x]
      const upLeft = x >= channels ? prev[x - channels] : 0
      let value
      switch (filter) {
        case 0:
          value = rawByte
          break
        case 1:
          value = (rawByte + left) & 0xff
          break
        case 2:
          value = (rawByte + up) & 0xff
          break
        case 3:
          value = (rawByte + ((left + up) >> 1)) & 0xff
          break
        case 4:
          value = (rawByte + paethPredictor(left, up, upLeft)) & 0xff
          break
        default:
          throw new Error(`gif-encoder: filtro PNG desconhecido ${filter}`)
      }
      curr[x] = value
    }
    raw.set(curr, y * stride)
    const swap = prev
    prev = curr
    curr = swap
    sourceOffset += stride
  }
  const data = new Uint8Array(width * height * 4)
  if (colorType === 6) {
    data.set(raw)
  } else if (colorType === 2) {
    for (let index = 0, pixel = 0; index < raw.length; index += 3, pixel += 4) {
      data[pixel] = raw[index]
      data[pixel + 1] = raw[index + 1]
      data[pixel + 2] = raw[index + 2]
      data[pixel + 3] = 255
    }
  } else if (colorType === 0) {
    for (let index = 0, pixel = 0; index < raw.length; index += 1, pixel += 4) {
      const gray = raw[index]
      data[pixel] = gray
      data[pixel + 1] = gray
      data[pixel + 2] = gray
      data[pixel + 3] = 255
    }
  } else if (colorType === 4) {
    for (let index = 0, pixel = 0; index < raw.length; index += 2, pixel += 4) {
      const gray = raw[index]
      data[pixel] = gray
      data[pixel + 1] = gray
      data[pixel + 2] = gray
      data[pixel + 3] = raw[index + 1]
    }
  } else if (colorType === 3) {
    if (!palette) throw new Error('gif-encoder: PNG indexado sem PLTE')
    for (let index = 0, pixel = 0; index < raw.length; index += 1, pixel += 4) {
      const paletteIndex = raw[index]
      data[pixel] = palette[paletteIndex * 3] ?? 0
      data[pixel + 1] = palette[paletteIndex * 3 + 1] ?? 0
      data[pixel + 2] = palette[paletteIndex * 3 + 2] ?? 0
      data[pixel + 3] = transparency && paletteIndex < transparency.length ? transparency[paletteIndex] : 255
    }
  }
  return { width, height, data }
}

function buildHistogram(rgbaFrames, sampleStep = 2) {
  const counts = new Uint32Array(32768)
  const sumsR = new Float64Array(32768)
  const sumsG = new Float64Array(32768)
  const sumsB = new Float64Array(32768)
  for (const frame of rgbaFrames) {
    const data = frame.data
    const pixels = frame.width * frame.height
    for (let pixel = 0; pixel < pixels; pixel += sampleStep) {
      const offset = pixel * 4
      const r = data[offset]
      const g = data[offset + 1]
      const b = data[offset + 2]
      const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
      counts[bin] += 1
      sumsR[bin] += r
      sumsG[bin] += g
      sumsB[bin] += b
    }
  }
  const bins = []
  for (let bin = 0; bin < 32768; bin += 1) {
    if (counts[bin] <= 0) continue
    bins.push({
      bin,
      count: counts[bin],
      r: sumsR[bin] / counts[bin],
      g: sumsG[bin] / counts[bin],
      b: sumsB[bin] / counts[bin]
    })
  }
  return bins
}

function boxStats(entries) {
  let rMin = 255
  let rMax = 0
  let gMin = 255
  let gMax = 0
  let bMin = 255
  let bMax = 0
  let count = 0
  let sumR = 0
  let sumG = 0
  let sumB = 0
  for (const entry of entries) {
    if (entry.r < rMin) rMin = entry.r
    if (entry.r > rMax) rMax = entry.r
    if (entry.g < gMin) gMin = entry.g
    if (entry.g > gMax) gMax = entry.g
    if (entry.b < bMin) bMin = entry.b
    if (entry.b > bMax) bMax = entry.b
    count += entry.count
    sumR += entry.r * entry.count
    sumG += entry.g * entry.count
    sumB += entry.b * entry.count
  }
  return {
    entries,
    count,
    sumR,
    sumG,
    sumB,
    rMin,
    rMax,
    gMin,
    gMax,
    bMin,
    bMax
  }
}

function splitBox(box) {
  const ranges = [
    { channel: 'r', range: box.rMax - box.rMin },
    { channel: 'g', range: box.gMax - box.gMin },
    { channel: 'b', range: box.bMax - box.bMin }
  ].sort((a, b) => b.range - a.range)
  const channel = ranges[0].channel
  if (ranges[0].range <= 0) return null
  const sorted = box.entries.slice().sort((a, b) => a[channel] - b[channel])
  const half = box.count / 2
  let accumulated = 0
  let splitIndex = 0
  for (let index = 0; index < sorted.length; index += 1) {
    accumulated += sorted[index].count
    if (accumulated >= half) {
      splitIndex = index + 1
      break
    }
  }
  if (splitIndex <= 0) splitIndex = 1
  if (splitIndex >= sorted.length) splitIndex = sorted.length - 1
  if (splitIndex <= 0) return null
  return [sorted.slice(0, splitIndex), sorted.slice(splitIndex)]
}

function buildPalette(rgbaFrames, maxColors = 256) {
  const sampleStep = rgbaFrames.length > 12 ? 3 : 2
  const entries = buildHistogram(rgbaFrames, sampleStep)
  if (entries.length === 0) return { palette: new Uint8Array(768), paletteCount: 1 }
  let boxes = [boxStats(entries)]
  while (boxes.length < maxColors) {
    let bestIndex = -1
    let bestPriority = -1
    for (let index = 0; index < boxes.length; index += 1) {
      const box = boxes[index]
      if (box.entries.length < 2) continue
      const range = Math.max(box.rMax - box.rMin, box.gMax - box.gMin, box.bMax - box.bMin)
      if (range <= 0) continue
      const priority = box.count * (range + 1)
      if (priority > bestPriority) {
        bestPriority = priority
        bestIndex = index
      }
    }
    if (bestIndex < 0) break
    const box = boxes[bestIndex]
    const parts = splitBox(box)
    if (!parts) break
    boxes.splice(bestIndex, 1, boxStats(parts[0]), boxStats(parts[1]))
  }
  const palette = new Uint8Array(768)
  const used = Math.min(boxes.length, maxColors)
  for (let index = 0; index < used; index += 1) {
    const box = boxes[index]
    palette[index * 3] = Math.max(0, Math.min(255, Math.round(box.sumR / box.count)))
    palette[index * 3 + 1] = Math.max(0, Math.min(255, Math.round(box.sumG / box.count)))
    palette[index * 3 + 2] = Math.max(0, Math.min(255, Math.round(box.sumB / box.count)))
  }
  return { palette, paletteCount: Math.max(1, used) }
}

function buildLookupTable(palette, paletteCount) {
  const lut = new Uint8Array(32768)
  for (let bin = 0; bin < 32768; bin += 1) {
    const r = ((bin >> 10) & 0x1f) * 8 + 4
    const g = ((bin >> 5) & 0x1f) * 8 + 4
    const b = (bin & 0x1f) * 8 + 4
    let bestIndex = 0
    let bestDistance = Infinity
    for (let p = 0; p < paletteCount; p += 1) {
      const pr = palette[p * 3]
      const pg = palette[p * 3 + 1]
      const pb = palette[p * 3 + 2]
      const dr = r - pr
      const dg = g - pg
      const db = b - pb
      const distance = dr * dr * 2 + dg * dg * 4 + db * db
      if (distance < bestDistance) {
        bestDistance = distance
        bestIndex = p
        if (distance === 0) break
      }
    }
    lut[bin] = bestIndex
  }
  return lut
}

function quantizeFrame(rgba, lut) {
  const pixels = rgba.length / 4
  const indices = new Uint8Array(pixels)
  for (let pixel = 0; pixel < pixels; pixel += 1) {
    const offset = pixel * 4
    const r = rgba[offset]
    const g = rgba[offset + 1]
    const b = rgba[offset + 2]
    const bin = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    indices[pixel] = lut[bin]
  }
  return indices
}

function lzwEncodeStream(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize
  const eoiCode = clearCode + 1
  let codeSize = minCodeSize + 1
  let nextCode = eoiCode + 1
  let dictionary = new Map()
  const bytes = []
  let bitBuffer = 0
  let bitCount = 0
  const emit = (code) => {
    bitBuffer |= code << bitCount
    bitCount += codeSize
    while (bitCount >= 8) {
      bytes.push(bitBuffer & 0xff)
      bitBuffer >>>= 8
      bitCount -= 8
    }
  }
  emit(clearCode)
  if (indices.length === 0) {
    emit(eoiCode)
    if (bitCount > 0) bytes.push(bitBuffer & 0xff)
    return Uint8Array.from(bytes)
  }
  let prefix = indices[0]
  for (let index = 1; index < indices.length; index += 1) {
    const symbol = indices[index]
    const key = (prefix << 8) | symbol
    const found = dictionary.get(key)
    if (found !== undefined) {
      prefix = found
      continue
    }
    emit(prefix)
    if (nextCode < 4096) {
      dictionary.set(key, nextCode)
      nextCode += 1
      if (nextCode > 1 << codeSize && codeSize < 12) codeSize += 1
    } else {
      emit(clearCode)
      dictionary = new Map()
      codeSize = minCodeSize + 1
      nextCode = eoiCode + 1
    }
    prefix = symbol
  }
  emit(prefix)
  emit(eoiCode)
  if (bitCount > 0) bytes.push(bitBuffer & 0xff)
  return Uint8Array.from(bytes)
}

function writeSubBlocks(target, data) {
  let offset = 0
  while (offset < data.length) {
    const size = Math.min(255, data.length - offset)
    target.push(size)
    for (let index = 0; index < size; index += 1) target.push(data[offset + index])
    offset += size
  }
  target.push(0)
}

function pushUInt16(target, value) {
  target.push(value & 0xff, (value >> 8) & 0xff)
}

function encodeGifOnce(frames, options = {}) {
  if (!Array.isArray(frames) || frames.length === 0) throw new Error('gif-encoder: nenhum frame informado')
  const maxColors = Math.max(2, Math.min(256, options.maxColors ?? 256))
  const width = frames[0].width
  const height = frames[0].height
  for (const frame of frames) {
    if (frame.width !== width || frame.height !== height) {
      throw new Error('gif-encoder: todos os frames precisam ter as mesmas dimensões')
    }
  }
  const { palette, paletteCount } = buildPalette(frames, maxColors)
  const lut = buildLookupTable(palette, paletteCount)
  const quantized = frames.map((frame) => quantizeFrame(frame.data, lut))

  const outFrames = []
  let previous = null
  for (let index = 0; index < frames.length; index += 1) {
    const indices = quantized[index]
    const delayMs = Number.isFinite(frames[index].delayMs) ? frames[index].delayMs : 1000
    if (previous) {
      let minX = width
      let maxX = -1
      let minY = height
      let maxY = -1
      for (let y = 0; y < height; y += 1) {
        const rowOffset = y * width
        for (let x = 0; x < width; x += 1) {
          if (indices[rowOffset + x] !== previous[rowOffset + x]) {
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y < minY) minY = y
            if (y > maxY) maxY = y
          }
        }
      }
      if (maxX < minX || maxY < minY) {
        const last = outFrames[outFrames.length - 1]
        last.delayMs += delayMs
        continue
      }
      const rectWidth = maxX - minX + 1
      const rectHeight = maxY - minY + 1
      const rectData = new Uint8Array(rectWidth * rectHeight)
      for (let y = 0; y < rectHeight; y += 1) {
        const sourceStart = (minY + y) * width + minX
        rectData.set(indices.subarray(sourceStart, sourceStart + rectWidth), y * rectWidth)
      }
      outFrames.push({
        left: minX,
        top: minY,
        width: rectWidth,
        height: rectHeight,
        data: rectData,
        delayMs
      })
    } else {
      outFrames.push({ left: 0, top: 0, width, height, data: indices, delayMs })
    }
    previous = indices
  }

  const bytes = []
  for (const char of 'GIF89a') bytes.push(char.charCodeAt(0))
  pushUInt16(bytes, width)
  pushUInt16(bytes, height)
  bytes.push(0xf7, 0x00, 0x00)
  for (let index = 0; index < 768; index += 1) bytes.push(palette[index] ?? 0)
  // Loop infinito (NETSCAPE2.0)
  bytes.push(0x21, 0xff, 0x0b)
  for (const char of 'NETSCAPE2.0') bytes.push(char.charCodeAt(0))
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00)

  for (const frame of outFrames) {
    const delayCs = Math.max(2, Math.min(65535, Math.round(frame.delayMs / 10)))
    // Graphic Control Extension: disposal 1 (do not dispose), sem transparência.
    bytes.push(0x21, 0xf9, 0x04, 0x04)
    pushUInt16(bytes, delayCs)
    bytes.push(0x00, 0x00)
    // Image Descriptor
    bytes.push(0x2c)
    pushUInt16(bytes, frame.left)
    pushUInt16(bytes, frame.top)
    pushUInt16(bytes, frame.width)
    pushUInt16(bytes, frame.height)
    bytes.push(0x00)
    bytes.push(8)
    const compressed = lzwEncodeStream(frame.data, 8)
    writeSubBlocks(bytes, compressed)
  }
  bytes.push(0x3b)
  const buffer = Buffer.from(bytes)
  const totalDelayMs = outFrames.reduce((sum, frame) => sum + frame.delayMs, 0)
  return {
    buffer,
    width,
    height,
    frameCount: frames.length,
    encodedFrames: outFrames.length,
    paletteCount,
    maxColors,
    totalDelayMs,
    bytes: buffer.length,
    delaysMs: outFrames.map((frame) => frame.delayMs),
    rects: outFrames.map((frame) => ({
      left: frame.left,
      top: frame.top,
      width: frame.width,
      height: frame.height
    }))
  }
}

function thinFrames(frames) {
  if (frames.length <= 4) return frames
  const kept = []
  for (let index = 0; index < frames.length; index += 1) {
    const isEdge = index === 0 || index === frames.length - 1
    if (isEdge || index % 2 === 0) kept.push(frames[index])
  }
  if (kept.length === frames.length) return frames
  return kept
}

/**
 * Codifica frames RGBA em GIF89a com fallback inteligente de tamanho.
 * @param {{frames: {data: Uint8Array, width: number, height: number, delayMs?: number}[], maxColors?: number, maxBytes?: number}} options
 */
export function encodeGif(options) {
  const frames = (options.frames ?? []).map((frame) => ({
    data: frame.data,
    width: frame.width,
    height: frame.height,
    delayMs: frame.delayMs ?? 1000
  }))
  const maxBytes = options.maxBytes ?? null
  const targetMaxColors = options.maxColors ?? 256
  let result = encodeGifOnce(frames, { maxColors: targetMaxColors })
  const attempts = [result]
  if (maxBytes && result.bytes > maxBytes) {
    for (const colors of [192, 128, 96, 64]) {
      if (colors >= targetMaxColors) continue
      result = encodeGifOnce(frames, { maxColors: colors })
      attempts.push(result)
      if (result.bytes <= maxBytes) return { ...result, attempts: attempts.length }
    }
  }
  let working = frames
  while (maxBytes && result.bytes > maxBytes && working.length > 4) {
    working = thinFrames(working)
    result = encodeGifOnce(working, { maxColors: Math.min(128, targetMaxColors) })
    attempts.push(result)
  }
  return { ...result, attempts: attempts.length }
}

/**
 * Decodifica PNGs (buffers) e codifica GIF89a.
 * @param {{png: Buffer, delayMs?: number}[]} pngFrames
 * @param {{maxColors?: number, maxBytes?: number}} options
 */
export function encodeGifFromPngFrames(pngFrames, options = {}) {
  const frames = pngFrames.map((entry) => {
    const decoded = decodePng(entry.png)
    return {
      data: decoded.data,
      width: decoded.width,
      height: decoded.height,
      delayMs: entry.delayMs ?? 1000
    }
  })
  return encodeGif({ frames, maxColors: options.maxColors, maxBytes: options.maxBytes })
}

export function readPngDimensions(buffer) {
  const decoded = decodePng(buffer)
  return { width: decoded.width, height: decoded.height }
}
