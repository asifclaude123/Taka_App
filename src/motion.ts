import { flushSync } from 'react-dom'

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Sheets are removed from the page as soon as they close, so they would vanish in one frame.
 * Just before that, put a copy of the top sheet (and its dim background) on the page and slide
 * it down, so every close looks like the sheet going away. The copy can't be touched.
 */
export function ghostClose() {
  if (reduced()) return
  const sheets = document.querySelectorAll<HTMLElement>('.sheet:not(.ghost)')
  const s = sheets[sheets.length - 1]
  if (!s || s.style.transform.includes('100%')) return // already dragged off screen
  const scrims = document.querySelectorAll<HTMLElement>('.scrim:not(.ghost)')
  const sc = scrims[scrims.length - 1]
  const g = s.cloneNode(true) as HTMLElement
  g.classList.add('ghost'); g.setAttribute('aria-hidden', 'true'); g.inert = true
  g.style.animation = 'none'
  // keep where each scrolling part was
  const from = s.querySelectorAll<HTMLElement>('.sheet-scroll, .sheet-mid')
  const to = g.querySelectorAll<HTMLElement>('.sheet-scroll, .sheet-mid')
  document.body.appendChild(g)
  to.forEach((el, i) => { el.scrollTop = from[i]?.scrollTop ?? 0 })
  const start = s.style.transform || 'translateY(0)'
  g.animate([{ transform: start }, { transform: 'translateY(100%)' }], { duration: 260, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' }).finished.then(() => g.remove(), () => g.remove())
  if (sc) {
    const gs = sc.cloneNode(true) as HTMLElement
    gs.classList.add('ghost'); gs.style.animation = 'none'
    document.body.insertBefore(gs, g)
    gs.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, easing: 'ease', fill: 'forwards' }).finished.then(() => gs.remove(), () => gs.remove())
  }
}

/** Change screens with a short cross-fade where the browser supports it. */
export function softly(fn: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown }
  if (!d.startViewTransition || reduced()) return fn()
  try { d.startViewTransition(() => flushSync(fn)) } catch { fn() }
}
