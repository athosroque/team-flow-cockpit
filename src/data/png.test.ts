// Round-trip do codec PNG mínimo usado para reduzir avatares sem dependências externas.
import { assert, test } from 'orca/testing'
import { decodePng, downscale, encodePng, pngToDataUrl } from './png'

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
