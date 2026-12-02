import * as THREE from 'three'
import {
  ADVECT_DYE_FRAG,
  ADVECT_VEL_FRAG,
  BUOYANCY_FRAG,
  CLEAR_FRAG,
  CURL_FRAG,
  DIVERGENCE_FRAG,
  FLUID_VERT,
  GRADIENT_SUBTRACT_FRAG,
  PRESSURE_FRAG,
  SAAB_FILL_FRAG,
  SPLAT_DYE_FRAG,
  SPLAT_VEL_FRAG,
  VORTICITY_FRAG,
} from './fluidShaders.ts'

export interface FluidStepParams {
  dt: number
  time: number
  wordWidth: number
  wordHeight: number
  pivotX: number
  pivotY: number
  angle: number
  inkEmit: number
  scrollBoost: number
  pointerTankX: number
  pointerTankY: number
  pointerVelX: number
  pointerVelY: number
  saabWidth: number
  saabHeight: number
  saabCenterY: number
}

interface DoubleFBO {
  read: THREE.WebGLRenderTarget
  write: THREE.WebGLRenderTarget
  swap: () => void
  dispose: () => void
}

const SIM_W = 256
const SIM_H = 512
const DYE_W = 768
const DYE_H = 1536
const PRESSURE_ITERS = 18

function createFBO(
  width: number,
  height: number,
  type: THREE.TextureDataType,
  filter: THREE.MagnificationTextureFilter,
): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    minFilter: filter,
    magFilter: filter,
    format: THREE.RGBAFormat,
    type,
    depthBuffer: false,
    stencilBuffer: false,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  })
}

function createDoubleFBO(
  width: number,
  height: number,
  type: THREE.TextureDataType,
  filter: THREE.MagnificationTextureFilter,
): DoubleFBO {
  const fbo: DoubleFBO = {
    read: createFBO(width, height, type, filter),
    write: createFBO(width, height, type, filter),
    swap() {
      const tmp = fbo.read
      fbo.read = fbo.write
      fbo.write = tmp
    },
    dispose() {
      fbo.read.dispose()
      fbo.write.dispose()
    },
  }
  return fbo
}

export class FluidSolver {
  private readonly gl: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.OrthographicCamera
  private readonly quadGeo: THREE.PlaneGeometry
  private readonly quadMesh: THREE.Mesh

  private readonly velocity: DoubleFBO
  private readonly pressure: DoubleFBO
  private readonly dye: DoubleFBO
  private readonly saabFill: DoubleFBO
  private readonly divergence: THREE.WebGLRenderTarget
  private readonly curl: THREE.WebGLRenderTarget

  private readonly simTexel = new THREE.Vector2(1 / SIM_W, 1 / SIM_H)
  private readonly dyeTexel = new THREE.Vector2(1 / DYE_W, 1 / DYE_H)

  private readonly clearMat: THREE.ShaderMaterial
  private readonly splatDyeMat: THREE.ShaderMaterial
  private readonly splatVelMat: THREE.ShaderMaterial
  private readonly buoyancyMat: THREE.ShaderMaterial
  private readonly curlMat: THREE.ShaderMaterial
  private readonly vorticityMat: THREE.ShaderMaterial
  private readonly divergenceMat: THREE.ShaderMaterial
  private readonly pressureMat: THREE.ShaderMaterial
  private readonly gradientSubMat: THREE.ShaderMaterial
  private readonly advectVelMat: THREE.ShaderMaterial
  private readonly advectDyeMat: THREE.ShaderMaterial
  private readonly saabFillMat: THREE.ShaderMaterial

  constructor(gl: THREE.WebGLRenderer, wordTex: THREE.Texture, saabTex: THREE.Texture) {
    this.gl = gl

    if (gl.capabilities.isWebGL2) {
      gl.extensions.get('EXT_color_buffer_float')
      gl.extensions.get('EXT_color_buffer_half_float')
    }

    const canHalfFloat =
      gl.capabilities.isWebGL2 &&
      (gl.extensions.has('EXT_color_buffer_float') ||
        gl.extensions.has('EXT_color_buffer_half_float'))

    const fboType = canHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType

    this.velocity = createDoubleFBO(SIM_W, SIM_H, fboType, THREE.LinearFilter)
    this.pressure = createDoubleFBO(SIM_W, SIM_H, fboType, THREE.NearestFilter)
    this.dye = createDoubleFBO(DYE_W, DYE_H, fboType, THREE.LinearFilter)
    this.saabFill = createDoubleFBO(DYE_W, DYE_H, fboType, THREE.LinearFilter)
    this.divergence = createFBO(SIM_W, SIM_H, fboType, THREE.NearestFilter)
    this.curl = createFBO(SIM_W, SIM_H, fboType, THREE.NearestFilter)

    this.scene = new THREE.Scene()
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.quadGeo = new THREE.PlaneGeometry(2, 2)

    const makeMat = (
      fragmentShader: string,
      uniforms: Record<string, THREE.IUniform>,
    ): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        vertexShader: FLUID_VERT,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uTexelSize: { value: this.simTexel },
          ...uniforms,
        },
      })

    this.clearMat = makeMat(CLEAR_FRAG, {
      uTexture: { value: null },
      uValue: { value: 0.8 },
    })

    this.splatDyeMat = makeMat(SPLAT_DYE_FRAG, {
      uTexelSize: { value: this.dyeTexel },
      uTarget: { value: null },
      uWordTex: { value: wordTex },
      uWordWidth: { value: 1.38 },
      uWordHeight: { value: 0.3 },
      uPivot: { value: new THREE.Vector2(-0.69, 0.052) },
      uAngle: { value: 0 },
      uTime: { value: 0 },
      uDt: { value: 0.016 },
      uInkEmit: { value: 0 },
      uScrollBoost: { value: 0 },
    })

    this.splatVelMat = makeMat(SPLAT_VEL_FRAG, {
      uTarget: { value: null },
      uDye: { value: null },
      uWordTex: { value: wordTex },
      uWordWidth: { value: 1.38 },
      uWordHeight: { value: 0.3 },
      uPivot: { value: new THREE.Vector2(-0.99, 0.052) },
      uAngle: { value: 0 },
      uTime: { value: 0 },
      uDt: { value: 0.016 },
      uInkEmit: { value: 0 },
      uScrollBoost: { value: 0 },
      uPointerTank: { value: new THREE.Vector2(0, -10) },
      uPointerVel: { value: new THREE.Vector2(0, 0) },
      uSaabTex: { value: saabTex },
      uSaabCenter: { value: new THREE.Vector2(0, -3.0) },
      uSaabWidth: { value: 1.48 },
      uSaabHeight: { value: 0.35 },
    })

    this.buoyancyMat = makeMat(BUOYANCY_FRAG, {
      uVelocity: { value: null },
      uDye: { value: null },
      uTime: { value: 0 },
      uDt: { value: 0.016 },
      uGravity: { value: 0.72 },
    })

    this.curlMat = makeMat(CURL_FRAG, {
      uVelocity: { value: null },
    })

    this.vorticityMat = makeMat(VORTICITY_FRAG, {
      uVelocity: { value: null },
      uCurl: { value: null },
      uCurlStrength: { value: 34.0 },
      uDt: { value: 0.016 },
    })

    this.divergenceMat = makeMat(DIVERGENCE_FRAG, {
      uVelocity: { value: null },
    })

    this.pressureMat = makeMat(PRESSURE_FRAG, {
      uPressure: { value: null },
      uDivergence: { value: null },
    })

    this.gradientSubMat = makeMat(GRADIENT_SUBTRACT_FRAG, {
      uPressure: { value: null },
      uVelocity: { value: null },
    })

    this.advectVelMat = makeMat(ADVECT_VEL_FRAG, {
      uVelocity: { value: null },
      uDt: { value: 0.016 },
      uDissipation: { value: 0.986 },
    })

    this.advectDyeMat = makeMat(ADVECT_DYE_FRAG, {
      uTexelSize: { value: this.dyeTexel },
      uVelocity: { value: null },
      uSource: { value: null },
      uSaabFill: { value: null },
      uSaabTex: { value: saabTex },
      uSaabCenter: { value: new THREE.Vector2(0, -3.0) },
      uSaabWidth: { value: 1.48 },
      uSaabHeight: { value: 0.35 },
      uDt: { value: 0.016 },
      uDissipation: { value: 0.9993 },
    })

    this.saabFillMat = makeMat(SAAB_FILL_FRAG, {
      uTexelSize: { value: this.dyeTexel },
      uPrevFill: { value: null },
      uDye: { value: null },
      uSaabTex: { value: saabTex },
      uSaabCenter: { value: new THREE.Vector2(0, -3.0) },
      uSaabWidth: { value: 1.48 },
      uSaabHeight: { value: 0.35 },
      uDt: { value: 0.016 },
      uTime: { value: 0 },
      uInkEmit: { value: 0 },
    })

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.clearMat)
    this.quadMesh.frustumCulled = false
    this.scene.add(this.quadMesh)
  }

  get dyeTexture(): THREE.Texture {
    return this.dye.read.texture
  }

  get velTexture(): THREE.Texture {
    return this.velocity.read.texture
  }

  get saabFillTexture(): THREE.Texture {
    return this.saabFill.read.texture
  }

  private blit(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget): void {
    this.quadMesh.material = material
    this.gl.setRenderTarget(target)
    this.gl.render(this.scene, this.camera)
  }

  step(p: FluidStepParams): void {
    const prevTarget = this.gl.getRenderTarget()

    // 1. Splat submerged MEMON ink & micro-shear velocity
    this.splatDyeMat.uniforms.uTarget.value = this.dye.read.texture
    this.splatDyeMat.uniforms.uWordWidth.value = p.wordWidth
    this.splatDyeMat.uniforms.uWordHeight.value = p.wordHeight
    this.splatDyeMat.uniforms.uPivot.value.set(p.pivotX, p.pivotY)
    this.splatDyeMat.uniforms.uAngle.value = p.angle
    this.splatDyeMat.uniforms.uTime.value = p.time
    this.splatDyeMat.uniforms.uDt.value = p.dt
    this.splatDyeMat.uniforms.uInkEmit.value = p.inkEmit
    this.splatDyeMat.uniforms.uScrollBoost.value = p.scrollBoost
    this.blit(this.splatDyeMat, this.dye.write)
    this.dye.swap()

    this.splatVelMat.uniforms.uTarget.value = this.velocity.read.texture
    this.splatVelMat.uniforms.uDye.value = this.dye.read.texture
    this.splatVelMat.uniforms.uWordWidth.value = p.wordWidth
    this.splatVelMat.uniforms.uWordHeight.value = p.wordHeight
    this.splatVelMat.uniforms.uPivot.value.set(p.pivotX, p.pivotY)
    this.splatVelMat.uniforms.uAngle.value = p.angle
    this.splatVelMat.uniforms.uTime.value = p.time
    this.splatVelMat.uniforms.uDt.value = p.dt
    this.splatVelMat.uniforms.uInkEmit.value = p.inkEmit
    this.splatVelMat.uniforms.uScrollBoost.value = p.scrollBoost
    this.splatVelMat.uniforms.uPointerTank.value.set(p.pointerTankX, p.pointerTankY)
    this.splatVelMat.uniforms.uPointerVel.value.set(p.pointerVelX, p.pointerVelY)
    this.splatVelMat.uniforms.uSaabCenter.value.set(0, p.saabCenterY)
    this.splatVelMat.uniforms.uSaabWidth.value = p.saabWidth
    this.splatVelMat.uniforms.uSaabHeight.value = p.saabHeight
    this.blit(this.splatVelMat, this.velocity.write)
    this.velocity.swap()

    // 2. Heavy-ink gravity buoyancy (exact e6701ae physics)
    this.buoyancyMat.uniforms.uVelocity.value = this.velocity.read.texture
    this.buoyancyMat.uniforms.uDye.value = this.dye.read.texture
    this.buoyancyMat.uniforms.uTime.value = p.time
    this.buoyancyMat.uniforms.uDt.value = p.dt
    this.buoyancyMat.uniforms.uGravity.value = 0.72 + p.scrollBoost * 1.45
    this.blit(this.buoyancyMat, this.velocity.write)
    this.velocity.swap()

    // 3. Curl & Fedkiw vorticity confinement
    this.curlMat.uniforms.uVelocity.value = this.velocity.read.texture
    this.blit(this.curlMat, this.curl)

    this.vorticityMat.uniforms.uVelocity.value = this.velocity.read.texture
    this.vorticityMat.uniforms.uCurl.value = this.curl.texture
    this.vorticityMat.uniforms.uCurlStrength.value = 34.0
    this.vorticityMat.uniforms.uDt.value = p.dt
    this.blit(this.vorticityMat, this.velocity.write)
    this.velocity.swap()

    // 4. Divergence + pressure Poisson projection
    this.divergenceMat.uniforms.uVelocity.value = this.velocity.read.texture
    this.blit(this.divergenceMat, this.divergence)

    this.clearMat.uniforms.uTexture.value = this.pressure.read.texture
    this.clearMat.uniforms.uValue.value = 0.8
    this.blit(this.clearMat, this.pressure.write)
    this.pressure.swap()

    this.pressureMat.uniforms.uDivergence.value = this.divergence.texture
    for (let i = 0; i < PRESSURE_ITERS; i++) {
      this.pressureMat.uniforms.uPressure.value = this.pressure.read.texture
      this.blit(this.pressureMat, this.pressure.write)
      this.pressure.swap()
    }

    this.gradientSubMat.uniforms.uPressure.value = this.pressure.read.texture
    this.gradientSubMat.uniforms.uVelocity.value = this.velocity.read.texture
    this.blit(this.gradientSubMat, this.velocity.write)
    this.velocity.swap()

    // 5. Advect velocity & RK2-sharpened dye (absorbing into SAAB)
    this.advectVelMat.uniforms.uVelocity.value = this.velocity.read.texture
    this.advectVelMat.uniforms.uDt.value = p.dt
    this.advectVelMat.uniforms.uDissipation.value = p.inkEmit > 0.02 ? 0.986 : 0.9
    this.blit(this.advectVelMat, this.velocity.write)
    this.velocity.swap()

    this.advectDyeMat.uniforms.uVelocity.value = this.velocity.read.texture
    this.advectDyeMat.uniforms.uSource.value = this.dye.read.texture
    this.advectDyeMat.uniforms.uSaabFill.value = this.saabFill.read.texture
    this.advectDyeMat.uniforms.uSaabCenter.value.set(0, p.saabCenterY)
    this.advectDyeMat.uniforms.uSaabWidth.value = p.saabWidth
    this.advectDyeMat.uniforms.uSaabHeight.value = p.saabHeight
    this.advectDyeMat.uniforms.uDt.value = p.dt
    this.advectDyeMat.uniforms.uDissipation.value = p.inkEmit > 0.02 ? 0.9993 : 0.86
    this.blit(this.advectDyeMat, this.dye.write)
    this.dye.swap()

    // 6. Physically catch falling ink into SAAB & flow top-to-bottom inside letter strokes
    this.saabFillMat.uniforms.uPrevFill.value = this.saabFill.read.texture
    this.saabFillMat.uniforms.uDye.value = this.dye.read.texture
    this.saabFillMat.uniforms.uSaabCenter.value.set(0, p.saabCenterY)
    this.saabFillMat.uniforms.uSaabWidth.value = p.saabWidth
    this.saabFillMat.uniforms.uSaabHeight.value = p.saabHeight
    this.saabFillMat.uniforms.uDt.value = p.dt
    this.saabFillMat.uniforms.uTime.value = p.time
    this.saabFillMat.uniforms.uInkEmit.value = p.inkEmit
    this.blit(this.saabFillMat, this.saabFill.write)
    this.saabFill.swap()

    this.gl.setRenderTarget(prevTarget)
  }

  dispose(): void {
    this.velocity.dispose()
    this.pressure.dispose()
    this.dye.dispose()
    this.saabFill.dispose()
    this.divergence.dispose()
    this.curl.dispose()
    this.quadGeo.dispose()
    this.clearMat.dispose()
    this.splatDyeMat.dispose()
    this.splatVelMat.dispose()
    this.buoyancyMat.dispose()
    this.curlMat.dispose()
    this.vorticityMat.dispose()
    this.divergenceMat.dispose()
    this.pressureMat.dispose()
    this.gradientSubMat.dispose()
    this.advectVelMat.dispose()
    this.advectDyeMat.dispose()
    this.saabFillMat.dispose()
  }
}
