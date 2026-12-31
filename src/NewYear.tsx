import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import '@fontsource/instrument-serif/latin-400.css'
import { haptic } from './haptics'

/*
 * New Year card, shown every time the app is opened (or brought back after a while) on 1 January.
 * Square, closes by itself after a short moment, or with ✕ / a tap anywhere.
 */
const SHOW_MS = 2600 // the card is fully readable for ~2 seconds, plus its entrance

export function isNewYearDay(d = new Date()) { return d.getMonth() === 0 && d.getDate() === 1 }

export function useNewYear() {
  const [open, setOpen] = useState(() => isNewYearDay())
  useEffect(() => {
    let hiddenAt = 0
    const onVis = () => {
      if (document.hidden) { hiddenAt = Date.now(); return }
      if (isNewYearDay() && hiddenAt && Date.now() - hiddenAt > 30_000) setOpen(true) // came back to the app
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])
  return [open, () => setOpen(false)] as const
}

/** Layered "velvet" tree drawn in SVG (original artwork): rows of hanging rounded petals, upper rows in front. */
function petal(r: number, h: number) {
  return `M0 ${-h} C ${r * 1.05} ${-h * 0.62} ${r} ${-r * 1.35} ${r} ${-r} A ${r} ${r} 0 0 1 ${-r} ${-r} C ${-r} ${-r * 1.35} ${-r * 1.05} ${-h * 0.62} 0 ${-h} Z`
}
function Tree() {
  // [bottom y of the row, petals, petal radius]
  const rows: [number, number, number][] = [[96, 2, 17], [128, 3, 18], [162, 3, 20], [198, 4, 21], [236, 5, 22], [276, 5, 24], [318, 6, 25]]
  return (
    <svg className="ny-tree" viewBox="0 0 260 330" aria-hidden>
      <defs>
        <linearGradient id="ny-petal" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#0F4F29" /><stop offset=".55" stopColor="#1E7C43" /><stop offset=".9" stopColor="#3B9E5E" /><stop offset="1" stopColor="#2A8A4D" /></linearGradient>
        <radialGradient id="ny-ball" cx="35%" cy="30%" r="70%"><stop offset="0" stopColor="#52BE79" /><stop offset="1" stopColor="#135A2F" /></radialGradient>
        <filter id="ny-velvet" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="7" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .12 0" result="g" />
          <feComposite in="g" in2="SourceGraphic" operator="in" result="gs" />
          <feMerge><feMergeNode in="SourceGraphic" /><feMergeNode in="gs" /></feMerge>
        </filter>
        <filter id="ny-shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#03170b" floodOpacity=".5" /></filter>
      </defs>
      <g filter="url(#ny-shadow)">
        {rows.map((_, k) => {
          const ri = rows.length - 1 - k // bottom rows first, so upper rows sit in front
          const [y, n, r] = rows[ri]
          const step = r * 1.55
          const x0 = 130 - ((n - 1) * step) / 2 + (ri % 2 ? 3 : -3)
          return (
            <g key={ri} className="ny-row" style={{ animationDelay: ri * 80 + 200 + 'ms' }}>
              {Array.from({ length: n }, (_, i) => (
                <path key={i} transform={`translate(${x0 + i * step} ${y}) rotate(${(i - (n - 1) / 2) * 7})`} d={petal(r, r * 3)} fill="url(#ny-petal)" stroke="#0B3D1F" strokeOpacity=".55" strokeWidth="1" filter="url(#ny-velvet)" />
              ))}
            </g>
          )
        })}
        <g className="ny-row" style={{ animationDelay: '800ms' }}>
          <circle cx="86" cy="196" r="9" fill="url(#ny-ball)" /><circle cx="186" cy="246" r="10" fill="url(#ny-ball)" /><circle cx="112" cy="300" r="11" fill="url(#ny-ball)" />
        </g>
        <path className="ny-star" d="M130 12l9.5 19 21 3-15.2 14.8 3.6 21-18.9-10-18.9 10 3.6-21L99.5 34l21-3z" fill="url(#ny-ball)" stroke="#0B3D1F" strokeOpacity=".5" filter="url(#ny-velvet)" />
      </g>
    </svg>
  )
}

export default function NewYearCard({ onClose }: { onClose: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const done = useRef(false)
  const close = () => {
    if (done.current) return
    done.current = true; setLeaving(true)
    setTimeout(onClose, 380)
  }
  useEffect(() => { haptic('success'); const t = setTimeout(close, SHOW_MS); return () => clearTimeout(t) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const year = new Date().getFullYear()
  return (
    <div className={'ny-wrap' + (leaving ? ' out' : '')} onClick={close} role="dialog" aria-label={`শুভ নববর্ষ ${year}`}>
      <div className="ny-card" onClick={e => { e.stopPropagation(); close() }}>
        <div className="ny-year"><span>{String(year).slice(0, 2)}</span><span>{String(year).slice(2)}</span></div>
        <Tree />
        <div className="ny-msg">
          <b>শুভ নববর্ষ</b>
          <span>{'{ নতুন বছরে প্রতিটা টাকা হোক পরিকল্পিত, প্রতিটা দিন হোক সুন্দর }'}</span>
        </div>
        <button className="ny-x" onClick={e => { e.stopPropagation(); close() }} aria-label="বন্ধ"><X size={18} /></button>
        <i className="ny-timer" style={{ animationDuration: SHOW_MS + 'ms' }} />
      </div>
    </div>
  )
}
