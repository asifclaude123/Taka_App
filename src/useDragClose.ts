import { useRef } from 'react'

/**
 * iOS-style sheet: drag the handle or the header down to close it.
 * Returns props for the sheet element; pulls of more than 110 px (or a quick flick) close it.
 */
export function useDragClose(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  const st = useRef<{ y: number; t: number; dy: number; on: boolean }>({ y: 0, t: 0, dy: 0, on: false })
  const onPointerDown = (e: React.PointerEvent) => {
    const el = e.target as HTMLElement
    if (!el.closest('.grab, .sheet-head') || el.closest('button, input, select, textarea')) return
    st.current = { y: e.clientY, t: performance.now(), dy: 0, on: true }
    ref.current?.setPointerCapture?.(e.pointerId)
    if (ref.current) ref.current.style.transition = 'none'
  }
  const onPointerMove = (e: React.PointerEvent) => {
    if (!st.current.on || !ref.current) return
    const dy = Math.max(0, e.clientY - st.current.y)
    st.current.dy = dy
    ref.current.style.transform = `translateY(${dy}px)`
  }
  const end = () => {
    if (!st.current.on || !ref.current) return
    const { dy, t } = st.current
    st.current.on = false
    const fast = dy > 40 && dy / Math.max(1, performance.now() - t) > 0.6
    ref.current.style.transition = 'transform .28s cubic-bezier(.2,.9,.3,1)'
    if (dy > 110 || fast) { ref.current.style.transform = 'translateY(100%)'; setTimeout(onClose, 180) }
    else ref.current.style.transform = ''
  }
  return { ref, onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end }
}
