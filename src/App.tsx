import { Suspense, useEffect, useRef } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { Experience } from './scene/Experience.tsx'
import { pointerState, scrollState } from './scene/scrollState.ts'

gsap.registerPlugin(ScrollTrigger)

export default function App() {
  const trackRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const trackEl = trackRef.current
    if (!trackEl) return

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: trackEl,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 1.25,
          onUpdate: (self) => {
            scrollState.velocity = THREE.MathUtils.clamp(self.getVelocity() / 2200, -1.5, 1.5)
          },
        },
      })

      tl.to(scrollState, { progress: 1, duration: 1, ease: 'none' }, 0)

      // Ruler-pivot clockwise rotation around fixed bottom-left corner of 'M'
      tl.to(scrollState, { angle: 0.04, duration: 0.14, ease: 'power1.inOut' }, 0)
      tl.to(scrollState, { angle: 0.114, duration: 0.22, ease: 'sine.inOut' }, 0.14)
      tl.to(scrollState, { angle: 0.142, duration: 0.64, ease: 'power1.out' }, 0.36)

      // Activate real Navier-Stokes ink emission once right side breaches waterline
      tl.to(scrollState, { inkEmit: 1, duration: 0.12, ease: 'power2.out' }, 0.11)

      // Smoothly pan downward down the tall tank following the sinking ink plumes to bottom SAAB
      tl.to(scrollState, { panY: 2.45, duration: 0.64, ease: 'none' }, 0.36)
    }, trackRef)

    ScrollTrigger.refresh()

    let lastX = pointerState.x
    let lastY = pointerState.y

    const handlePointerMove = (e: PointerEvent) => {
      const w = Math.max(window.innerWidth, 1)
      const h = Math.max(window.innerHeight, 1)
      const nx = e.clientX / w
      const ny = 1 - e.clientY / h

      pointerState.vx = THREE.MathUtils.clamp((nx - lastX) * 14, -1.5, 1.5)
      pointerState.vy = THREE.MathUtils.clamp((ny - lastY) * 14, -1.5, 1.5)
      pointerState.x = nx
      pointerState.y = ny

      lastX = nx
      lastY = ny
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true })

    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      ctx.revert()
    }
  }, [])

  return (
    <>
      <div className="webgl-stage">
        <Canvas
          flat
          dpr={[1, 1.5]}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.NoToneMapping,
          }}
          orthographic
          camera={{ position: [0, 0, 1], near: 0.1, far: 10 }}
        >
          <color attach="background" args={['#ffffff']} />
          <Suspense fallback={null}>
            <Experience />
          </Suspense>
        </Canvas>
      </div>
      <div ref={trackRef} className="scroll-track" aria-hidden="true" />
    </>
  )
}
