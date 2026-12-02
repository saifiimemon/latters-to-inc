import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { createWordTexture, MEMON_GLYPHS, SAAB_GLYPHS } from './createWordTexture.ts'
import { FluidSolver } from './fluid/FluidSolver.ts'
import { pointerState, scrollState } from './scrollState.ts'
import { FULLSCREEN_VERT } from './shaders/fullscreenVert.ts'
import { EXPERIENCE_FRAG } from './shaders/experienceFrag.ts'

const VIS_HEIGHT = 1.65
const BASE_WATERLINE = 0.54
const SAAB_CENTER_Y = -3.0

export function Experience() {
  const { gl, size } = useThree()
  const prevProgressRef = useRef(0)
  const scrollBoostRef = useRef(0)

  const memonAsset = useMemo(() => createWordTexture(MEMON_GLYPHS), [])
  const saabAsset = useMemo(() => createWordTexture(SAAB_GLYPHS), [])
  const solver = useMemo(
    () => new FluidSolver(gl, memonAsset.texture, saabAsset.texture),
    [gl, memonAsset, saabAsset],
  )

  const display = useMemo(() => {
    const quadGeo = new THREE.PlaneGeometry(2, 2)
    const material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: EXPERIENCE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uWordTex: { value: memonAsset.texture },
        uSaabTex: { value: saabAsset.texture },
        uSaabFillTex: { value: solver.saabFillTexture },
        uDyeTex: { value: solver.dyeTexture },
        uVelTex: { value: solver.velTexture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uVisSize: { value: new THREE.Vector2(2.9, VIS_HEIGHT) },
        uTime: { value: 0 },
        uWordWidth: { value: 1.38 },
        uWordHeight: { value: 0.3 },
        uPivot: { value: new THREE.Vector2(-0.99, 0.052) },
        uAngle: { value: 0 },
        uPanY: { value: 0 },
        uBaseWaterline: { value: BASE_WATERLINE },
        uParallax: { value: new THREE.Vector2(0, 0) },
        uInkEmit: { value: 0 },
        uSaabWidth: { value: 1.48 },
        uSaabHeight: { value: 0.35 },
        uSaabCenter: { value: new THREE.Vector2(0, SAAB_CENTER_Y) },
      },
    })
    return { quadGeo, material }
  }, [memonAsset, saabAsset, solver])

  useEffect(() => {
    return () => {
      display.quadGeo.dispose()
      display.material.dispose()
      solver.dispose()
      memonAsset.dispose()
      saabAsset.dispose()
    }
  }, [display, memonAsset, saabAsset, solver])

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.033)
    const elapsed = state.clock.elapsedTime

    // Smoothly damp scroll velocity & pointer parallax
    scrollState.velocity = THREE.MathUtils.lerp(scrollState.velocity, 0, Math.min(1, dt * 8))
    pointerState.vx = THREE.MathUtils.lerp(pointerState.vx, 0, Math.min(1, dt * 10))
    pointerState.vy = THREE.MathUtils.lerp(pointerState.vy, 0, Math.min(1, dt * 10))

    const targetParallaxX = (pointerState.x - 0.5) * 2
    const targetParallaxY = (pointerState.y - 0.5) * 2
    pointerState.parallaxX = THREE.MathUtils.lerp(
      pointerState.parallaxX,
      targetParallaxX,
      Math.min(1, dt * 5),
    )
    pointerState.parallaxY = THREE.MathUtils.lerp(
      pointerState.parallaxY,
      targetParallaxY,
      Math.min(1, dt * 5),
    )

    const width = Math.max(size.width, 1)
    const height = Math.max(size.height, 1)
    const aspect = width / height

    const visW = VIS_HEIGHT * aspect
    const wordWidth = Math.min(visW * 0.68, 1.38)
    const wordHeight = wordWidth / Math.max(memonAsset.wordAspect, 0.1)
    const pivotX = Math.max(-visW * 0.45, -wordWidth * 0.72)
    const pivotY = 0.052

    const saabWidth = Math.min(visW * 0.7, 1.48)
    const saabHeight = saabWidth / Math.max(saabAsset.wordAspect, 0.1)

    const pointerTankX = (pointerState.x - 0.5) * visW
    const pointerTankY = (pointerState.y - BASE_WATERLINE) * VIS_HEIGHT - scrollState.panY

    const scrollDelta = Math.max(0, scrollState.progress - prevProgressRef.current)
    prevProgressRef.current = scrollState.progress

    const rawBoost = Math.min(1.5, Math.max(0, scrollState.velocity) + scrollDelta * 35)
    scrollBoostRef.current = THREE.MathUtils.lerp(
      scrollBoostRef.current,
      rawBoost,
      Math.min(1, dt * 6),
    )
    const scrollBoost = scrollBoostRef.current
    const subSteps = scrollState.inkEmit > 0.01 ? Math.min(5, 1 + Math.floor(scrollDelta * 120)) : 1
    const stepDt = Math.min(dt, 0.018)

    for (let s = 0; s < subSteps; s++) {
      solver.step({
        dt: stepDt,
        time: elapsed,
        wordWidth,
        wordHeight,
        pivotX,
        pivotY,
        angle: scrollState.angle,
        inkEmit: scrollState.inkEmit,
        scrollBoost,
        pointerTankX,
        pointerTankY,
        pointerVelX: pointerState.vx * 0.6,
        pointerVelY: pointerState.vy * 0.6,
        saabWidth,
        saabHeight,
        saabCenterY: SAAB_CENTER_Y,
      })
    }

    const u = display.material.uniforms
    u.uDyeTex.value = solver.dyeTexture
    u.uVelTex.value = solver.velTexture
    u.uSaabFillTex.value = solver.saabFillTexture
    u.uResolution.value.set(width, height)
    u.uVisSize.value.set(visW, VIS_HEIGHT)
    u.uTime.value = elapsed
    u.uWordWidth.value = wordWidth
    u.uWordHeight.value = wordHeight
    u.uPivot.value.set(pivotX, pivotY)
    u.uAngle.value = scrollState.angle
    u.uPanY.value = scrollState.panY
    u.uParallax.value.set(pointerState.parallaxX, pointerState.parallaxY)
    u.uInkEmit.value = scrollState.inkEmit
    u.uSaabWidth.value = saabWidth
    u.uSaabHeight.value = saabHeight
    u.uSaabCenter.value.set(0, SAAB_CENTER_Y)
  })

  return (
    <mesh geometry={display.quadGeo} material={display.material} frustumCulled={false} />
  )
}
