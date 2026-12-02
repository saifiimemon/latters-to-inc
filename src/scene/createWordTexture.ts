import * as THREE from 'three'

export interface WordTextureAsset {
  texture: THREE.CanvasTexture
  wordAspect: number
  ready: Promise<void>
  dispose: () => void
}

export interface GlyphSpec {
  char: string
  kerningAfterRatio: number
}

export const MEMON_GLYPHS: readonly GlyphSpec[] = [
  { char: 'M', kerningAfterRatio: 0.055 },
  { char: 'E', kerningAfterRatio: 0.055 },
  { char: 'M', kerningAfterRatio: 0.055 },
  { char: 'O', kerningAfterRatio: 0.055 },
  { char: 'N', kerningAfterRatio: 0 },
]

export const SAAB_GLYPHS: readonly GlyphSpec[] = [
  { char: 'S', kerningAfterRatio: 0.045 },
  { char: 'A', kerningAfterRatio: 0.035 },
  { char: 'A', kerningAfterRatio: 0.045 },
  { char: 'B', kerningAfterRatio: 0 },
]

const FONT_SIZE = 320
const FONT_FAMILY = '"Montserrat", "Futura", "Helvetica Neue", Arial, sans-serif'
const FONT_SPEC = `800 ${FONT_SIZE}px ${FONT_FAMILY}`

export function createWordTexture(
  glyphs: readonly GlyphSpec[] = MEMON_GLYPHS,
): WordTextureAsset {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 460

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for word texture.')
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.colorSpace = THREE.NoColorSpace

  const asset: WordTextureAsset = {
    texture,
    wordAspect: canvas.width / canvas.height,
    ready: Promise.resolve(),
    dispose: () => {
      texture.dispose()
    },
  }

  const drawWord = () => {
    ctx.font = FONT_SPEC
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    let cursorX = 0
    let minX = Infinity
    let maxX = -Infinity
    let maxAscent = 0
    let maxDescent = 0

    const placements: Array<{ char: string; x: number }> = []

    for (let i = 0; i < glyphs.length; i++) {
      const { char, kerningAfterRatio } = glyphs[i]
      const metrics = ctx.measureText(char)

      const leftBound = metrics.actualBoundingBoxLeft ?? 0
      const rightBound = metrics.actualBoundingBoxRight ?? metrics.width
      const ascent = metrics.actualBoundingBoxAscent ?? FONT_SIZE * 0.72
      const descent = metrics.actualBoundingBoxDescent ?? 0

      placements.push({ char, x: cursorX })

      minX = Math.min(minX, cursorX - leftBound)
      maxX = Math.max(maxX, cursorX + rightBound)
      maxAscent = Math.max(maxAscent, ascent)
      maxDescent = Math.max(maxDescent, descent)

      cursorX += metrics.width + FONT_SIZE * kerningAfterRatio
    }

    const tightWidth = Math.max(1, maxX - minX)
    const tightHeight = Math.max(1, maxAscent + maxDescent)
    const pad = 10

    const targetWidth = 2048
    const scale = (targetWidth - pad * 2) / tightWidth
    const targetHeight = Math.max(64, Math.round(tightHeight * scale + pad * 2))

    canvas.width = targetWidth
    canvas.height = targetHeight

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.scale(scale, scale)
    ctx.font = FONT_SPEC
    ctx.fillStyle = '#000000'
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'

    const offsetX = pad / scale - minX
    const baselineY = pad / scale + maxAscent

    for (const item of placements) {
      ctx.fillText(item.char, offsetX + item.x, baselineY)
    }

    ctx.restore()

    asset.wordAspect = canvas.width / canvas.height
    texture.needsUpdate = true
  }

  drawWord()

  if (typeof document !== 'undefined' && 'fonts' in document) {
    asset.ready = (async () => {
      try {
        await document.fonts.load(FONT_SPEC)
        await document.fonts.ready
        drawWord()
      } catch {
        // Fallback system geometric sans already drawn
      }
    })()
  }

  return asset
}
