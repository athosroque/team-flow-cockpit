// FFmpeg tooling para o pipeline cinematográfico HiDPI 2x (Item #206, Estágio 1).
// - Resolve ffmpeg do PATH com fallback automático para `ffmpeg-static` (devDependency).
// - Codifica MP4 H.264 Full HD+ (1920x1200, 30 fps, CRF 16/17, yuv420p, faststart, sem metadados).
// - Extrai poster JPEG diretamente do frame inicial do MP4.
// - Codifica o GIF hero em 1200x750 via palettegen/paletteuse (lanczos), comparando dithers.
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'

export async function resolveFfmpegPath(env = process.env) {
  const override = (env.FFMPEG_PATH ?? '').trim()
  if (override) {
    if (!fs.existsSync(override)) throw new Error(`FFMPEG_PATH aponta para executável inexistente: ${override}`)
    return { path: override, source: 'env:FFMPEG_PATH' }
  }
  const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true })
  if (!probe.error && probe.status === 0) return { path: 'ffmpeg', source: 'PATH' }
  try {
    const mod = await import('ffmpeg-static')
    const candidate = mod.default ?? mod
    if (candidate && fs.existsSync(candidate)) return { path: candidate, source: 'ffmpeg-static' }
  } catch {}
  throw new Error('ffmpeg não encontrado no PATH nem em ffmpeg-static; rode npm install')
}

export async function runFfmpeg(ffmpegPath, args, options = {}) {
  const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  let stderr = ''
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8')
  })
  const [code] = await once(child, 'close')
  if (code !== 0 && !options.allowFailure) {
    throw new Error(`ffmpeg falhou (exit ${code}): ${stderr.slice(-2000)}`)
  }
  return { code, stderr }
}

export class Mp4FrameEncoder {
  constructor(options) {
    this.ffmpegPath = options.ffmpegPath
    this.outPath = options.outPath
    this.fps = options.fps ?? 30
    this.width = options.width ?? 1920
    this.height = options.height ?? 1200
    this.crf = options.crf ?? 16
    this.preset = options.preset ?? 'slow'
    this.child = null
    this.stderr = ''
    this.writeError = null
    this.closed = false
    this.closePromise = null
  }

  async start() {
    fs.mkdirSync(path.dirname(this.outPath), { recursive: true })
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      '-framerate',
      String(this.fps),
      '-i',
      '-',
      '-vf',
      'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-c:v',
      'libx264',
      '-preset',
      this.preset,
      '-crf',
      String(this.crf),
      '-r',
      String(this.fps),
      '-pix_fmt',
      'yuv420p',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-color_range',
      'tv',
      '-movflags',
      '+faststart',
      '-map_metadata',
      '-1',
      '-an',
      this.outPath
    ]
    this.child = spawn(this.ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true })
    this.child.stderr.on('data', (chunk) => {
      this.stderr += chunk.toString('utf8')
    })
    this.child.stdin.on('error', (error) => {
      this.writeError = error
    })
    this.closePromise = new Promise((resolve, reject) => {
      this.child.once('error', reject)
      this.child.once('close', (code) => {
        this.closed = true
        if (code !== 0) {
          reject(new Error(`ffmpeg MP4 falhou (exit ${code}): ${this.stderr.slice(-2000)}`))
        } else {
          resolve()
        }
      })
    })
    return this
  }

  async write(buffer) {
    if (this.writeError) throw this.writeError
    if (!this.child) throw new Error('Mp4FrameEncoder não iniciado')
    if (!this.child.stdin.write(buffer)) {
      await Promise.race([
        once(this.child.stdin, 'drain'),
        this.closePromise.then(() => {
          throw this.writeError ?? new Error('ffmpeg encerrou antes de receber todos os frames')
        })
      ])
    }
  }

  async finish() {
    if (!this.child) throw new Error('Mp4FrameEncoder não iniciado')
    this.child.stdin.end()
    await this.closePromise
    const bytes = fs.statSync(this.outPath).size
    return { bytes, outPath: this.outPath, crf: this.crf }
  }
}

export async function extractPoster(ffmpegPath, videoPath, posterPath) {
  fs.mkdirSync(path.dirname(posterPath), { recursive: true })
  await runFfmpeg(ffmpegPath, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-q:v',
    '2',
    '-map_metadata',
    '-1',
    posterPath
  ])
  return { bytes: fs.statSync(posterPath).size }
}

export async function encodeGif(options) {
  const {
    ffmpegPath,
    framesPattern,
    fps,
    width = 1200,
    height = 750,
    outPath,
    dither = 'bayer',
    bayerScale = 3,
    maxColors = 256,
    palettePath = outPath.replace(/\.gif$/i, '.palette.png')
  } = options
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  const scaleFilter = `scale=${width}:${height}:flags=lanczos`
  await runFfmpeg(ffmpegPath, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    String(fps),
    '-i',
    framesPattern,
    '-vf',
    `${scaleFilter},palettegen=max_colors=${maxColors}:stats_mode=diff`,
    '-update',
    '1',
    palettePath
  ])
  const paletteUse =
    dither === 'bayer'
      ? `paletteuse=dither=bayer:bayer_scale=${bayerScale}:diff_mode=rectangle`
      : 'paletteuse=dither=none:diff_mode=rectangle'
  await runFfmpeg(ffmpegPath, [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    String(fps),
    '-i',
    framesPattern,
    '-i',
    palettePath,
    '-lavfi',
    `[0:v]${scaleFilter}[x];[x][1:v]${paletteUse}`,
    '-loop',
    '0',
    '-map_metadata',
    '-1',
    outPath
  ])
  fs.rmSync(palettePath, { force: true })
  return { bytes: fs.statSync(outPath).size, outPath, dither, palettePath: null }
}

function parseDurationSeconds(stderr) {
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
  if (!match) return null
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3])
}

export async function probeMedia(ffmpegPath, filePath) {
  const { stderr } = await runFfmpeg(ffmpegPath, ['-hide_banner', '-i', filePath], { allowFailure: true })
  const durationSec = parseDurationSeconds(stderr)
  const lines = stderr.split(/\r?\n/)
  const streamLine = lines.find((line) => /Stream #0:0.*Video:/.test(line)) ?? ''
  const codec = /Video:\s*([a-z0-9_]+)/i.exec(streamLine)?.[1] ?? ''
  const afterCodec = streamLine.split('Video:')[1] ?? ''
  const parts = afterCodec.split(',').map((part) => part.trim())
  let pixFmt = ''
  let dimensions = null
  for (const part of parts) {
    if (!dimensions) {
      const dims = /^(\d{2,5})x(\d{2,5})(?:\s|$|\[)/.exec(part)
      if (dims) dimensions = { width: Number(dims[1]), height: Number(dims[2]) }
    }
    if (!pixFmt) {
      const fmt = /^([a-z0-9_]+)(?:\(|$)/.exec(part)
      if (fmt && fmt[1] !== 'video' && fmt[1] !== codec) pixFmt = fmt[1]
    }
  }
  const fpsMatch = /(\d+(?:\.\d+)?)\s*fps/.exec(streamLine)
  const fps = fpsMatch ? Number(fpsMatch[1]) : null
  const encoderLine = lines.find((line) => /encoder\s*:/.test(line)) ?? ''
  return {
    file: path.basename(filePath),
    codec,
    pixFmt,
    width: dimensions?.width ?? null,
    height: dimensions?.height ?? null,
    fps,
    durationSec,
    encoder: encoderLine.trim(),
    raw: stderr
  }
}
