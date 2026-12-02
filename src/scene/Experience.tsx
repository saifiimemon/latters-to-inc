import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { createWordTexture } from './createWordTexture.ts'
import { FluidSolver } from './fluid/FluidSolver.ts'
import { pointerState, scrollState } from './scrollState.ts'
import { FULLSCREEN_VERT } from './shaders/fullscreenVert.ts'
import { EXPERIENCE_FRAG } from './shaders/experienceFrag.ts'

const VIS_HEIGHT = 1.65
const BASE_WATERLINE = 0.54

export function Experience() {
  const { gl, size } = useThree()
  const prevProgressRef = useRef(0)

  const wordAsset = useMemo(() => createWordTexture(), [])
  const solver = useMemo(() => new FluidSolver(gl, wordAsset.texture), [gl, wordAsset])

  const display = useMemo(() => {
    const quadGeo = new THREE.PlaneGeometry(2, 2)
    const material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: EXPERIENCE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uWordTex: { value: wordAsset.texture },
        uDyeTex: { value: solver.dyeTexture },
        uVelTex: { value: solver.velTexture },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uVisSize: { value: new THREE.Vector2(2.9, VIS_HEIGHT) },
        uTime: { value: 0 },
        uWordWidth: { value: 1.38 },
        uWordHeight: { value: 0.3 },
        uPivot: { value: new THREE.Vector2(-0.69, 0.052) },
        uAngle: { value: 0 },
        uPanY: { value: 0 },
        uBaseWaterline: { value: BASE_WATERLINE },
        uParallax: { value: new THREE.Vector2(0, 0) },
        uInkEmit: { value: 0 },
      },
    })
    return { quadGeo, material }
  }, [solver, wordAsset])

  useEffect(() => {
    return () => {
      display.quadGeo.dispose()
      display.material.dispose()
      solver.dispose()
      wordAsset.dispose()
    }
  }, [display, solver, wordAsset])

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
    const wordHeight = wordWidth / Math.max(wordAsset.wordAspect, 0.1)
    const pivotX = -wordWidth * 0.5
    const pivotY = 0.052

    // Map pointer screen coordinates directly into tank (tx, ty)
    const pointerTankX = (pointerState.x - 0.5) * visW
    const pointerTankY = (pointerState.y - BASE_WATERLINE) * VIS_HEIGHT - scrollState.panY

    const scrollDelta = Math.max(0, scrollState.progress - prevProgressRef.current)
    prevProgressRef.current = scrollState.progress

    const scrollBoost = Math.min(1.5, Math.max(0, scrollState.velocity) + scrollDelta * 35)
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
      })
    }

    const u = display.material.uniforms
    u.uDyeTex.value = solver.dyeTexture
    u.uVelTex.value = solver.velTexture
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
  })

  return (
    <mesh geometry={display.quadGeo} material={display.material} frustumCulled={false} />
  )
}
