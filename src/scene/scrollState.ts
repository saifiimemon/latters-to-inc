export interface ScrollState {
  progress: number
  angle: number
  panY: number
  inkEmit: number
  velocity: number
}

export interface PointerState {
  x: number
  y: number
  vx: number
  vy: number
  parallaxX: number
  parallaxY: number
}

export const scrollState: ScrollState = {
  progress: 0,
  angle: 0,
  panY: 0,
  inkEmit: 0,
  velocity: 0,
}

export const pointerState: PointerState = {
  x: 0.5,
  y: 0.5,
  vx: 0,
  vy: 0,
  parallaxX: 0,
  parallaxY: 0,
}
