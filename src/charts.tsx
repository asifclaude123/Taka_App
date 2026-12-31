/* Small hand-made SVG charts in the app's colours. Every value has a text label; no chart library. */
import { useState } from 'react'
import { fmt } from './lib'

export const PALETTE = ['#1C8443', '#D89B2B', '#B4532A', '#3B7EA1', '#7A5BA6', '#5FAE7E', '#C46A8A', '#8C8A5A']
const short = (p: number) => { const t = Math.abs(p) / 100; return (p < 0 ? '−' : '') + (t >= 100000 ? (t / 100000).toFixed(1).replace(/\.0$/, '') + 'L' : t >= 1000 ? (t / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(t))) }
export { short as shortTaka }

/** Least-squares line through the values (for the trend line). */
export function trend(v: number[]) {
  const n = v.length; if (n < 2) return null
  const mx = (n - 1) / 2, my = v.reduce((s, x) => s + x, 0) / n
  let num = 0, den = 0
  v.forEach((y, x) => { num += (x - mx) * (y - my); den += (x - mx) ** 2 })
  const slope = den ? num / den : 0
  return { a: my - slope * mx, slope }
}

/** Bars per bucket with an optional trend line and moving average; tap a bar to read it. */
export function BarTrend({ data, color = 'var(--expense)', showTrend = true, avg = 0, highlight, upto }: { data: { label: string; value: number; sub?: string }[]; color?: string; showTrend?: boolean; avg?: number; highlight?: number; upto?: number /* last bar that has happened (later ones are in the future) */ }) {
  const [sel, setSel] = useState<number | null>(null)
  const W = 340, H = 150, P = 4, B = 18
  const max = Math.max(1, ...data.map(d => d.value))
  const bw = (W - P * 2) / Math.max(1, data.length)
  const y = (v: number) => H - B - (v / max) * (H - B - 10)
  const last = upto === undefined ? data.length - 1 : Math.min(data.length - 1, upto)
  const past = data.slice(0, last + 1)
  const t = showTrend && last >= 2 ? trend(past.map(d => d.value)) : null
  const ma = past.map((_, i) => { const s = past.slice(Math.max(0, i - 6), i + 1); return s.reduce((a, d) => a + d.value, 0) / s.length })
  const every = Math.ceil(data.length / 7)
  const cur = sel ?? highlight ?? null
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="বার চার্ট">
        {[0.5, 1].map(f => <line key={f} x1={0} x2={W} y1={y(max * f)} y2={y(max * f)} className="grid" />)}
        {data.map((d, i) => (
          <g key={i} onClick={() => setSel(sel === i ? null : i)}>
            <rect x={P + i * bw} y={0} width={bw} height={H} fill="transparent" />
            <rect className="bar-r" x={P + i * bw + bw * 0.16} y={y(d.value)} width={bw * 0.68} height={Math.max(d.value ? 2 : 0, H - B - y(d.value))} rx={Math.min(4, bw * 0.25)}
              fill={color} opacity={cur === null || cur === i ? 1 : 0.35} style={{ animationDelay: i * 12 + 'ms' }} />
            {i % every === 0 && <text x={P + i * bw + bw / 2} y={H - 4} className="ax" textAnchor="middle">{d.label}</text>}
          </g>
        ))}
        {past.length > 6 && <polyline className="ma" points={ma.map((v, i) => `${P + i * bw + bw / 2},${y(v)}`).join(' ')} />}
        {t && <line className="tl" x1={P + bw / 2} y1={y(Math.max(0, t.a))} x2={P + (last + 0.5) * bw} y2={y(Math.max(0, t.a + t.slope * last))} />}
        {avg > 0 && <line className="avg" x1={0} x2={W} y1={y(avg)} y2={y(avg)} />}
      </svg>
      <div className="chart-read">
        {cur !== null && data[cur] ? <><b>{data[cur].label}</b><span>{fmt(data[cur].value)}{data[cur].sub ? ' · ' + data[cur].sub : ''}</span></>
          : <span className="muted">{t ? (t.slope > 0 ? '↗ খরচ বাড়ার দিকে' : t.slope < 0 ? '↘ খরচ কমার দিকে' : '→ স্থির') : ''}{past.length > 6 ? ' · দাগ: ৭ দিনের গড়' : ''}{avg ? ' · সোজা দাগ: আগের গড়' : ''}</span>}
      </div>
    </div>
  )
}

/** Donut by category with a legend (top 6, the rest as "অন্যান্য"). */
export function Donut({ items }: { items: { name: string; amount: number }[] }) {
  const [sel, setSel] = useState<number | null>(null)
  const top = items.slice(0, 6)
  const rest = items.slice(6).reduce((s, x) => s + x.amount, 0)
  const parts = rest ? [...top, { name: 'অন্যান্য', amount: rest }] : top
  const total = parts.reduce((s, x) => s + x.amount, 0)
  if (!total) return <div className="empty">এই সময়ে কোনো খরচ নেই।</div>
  const R = 54, C = 2 * Math.PI * R
  let off = 0
  return (
    <div className="donut">
      <svg viewBox="0 0 140 140" role="img" aria-label="খাতভিত্তিক খরচ">
        <circle cx="70" cy="70" r={R} fill="none" stroke="var(--track)" strokeWidth="18" />
        {parts.map((p, i) => {
          const len = (p.amount / total) * C
          const el = <circle key={i} className="seg-c" cx="70" cy="70" r={R} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth={sel === i ? 22 : 18}
            strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" onClick={() => setSel(sel === i ? null : i)} style={{ animationDelay: i * 60 + 'ms' }} />
          off += len
          return el
        })}
        <text x="70" y="66" textAnchor="middle" className="dc1">{sel !== null ? Math.round((parts[sel].amount / total) * 100) + '%' : 'মোট'}</text>
        <text x="70" y="84" textAnchor="middle" className="dc2">{short(sel !== null ? parts[sel].amount : total)}</text>
      </svg>
      <div className="legend-list">
        {parts.map((p, i) => (
          <button key={i} className={'lg' + (sel === i ? ' on' : '')} onClick={() => setSel(sel === i ? null : i)}>
            <i style={{ background: PALETTE[i % PALETTE.length] }} /><span className="n">{p.name}</span><span className="v">{Math.round((p.amount / total) * 100)}%</span>
          </button>
        ))}
      </div>
    </div>
  )
}

const BINS: [number, number, string][] = [[0, 10000, '<১০০'], [10000, 50000, '১০০–৫০০'], [50000, 100000, '৫০০–১k'], [100000, 500000, '১k–৫k'], [500000, 1000000, '৫k–১০k'], [1000000, Infinity, '>১০k']]
/** How many expenses fall into each size range. */
export function Histogram({ amounts }: { amounts: number[] }) {
  const counts = BINS.map(([a, b]) => amounts.filter(x => x >= a && x < b).length)
  const sums = BINS.map(([a, b]) => amounts.filter(x => x >= a && x < b).reduce((s, x) => s + x, 0))
  const max = Math.max(1, ...counts)
  if (!amounts.length) return <div className="empty">এই সময়ে কোনো খরচ নেই।</div>
  return (
    <div className="hist">
      {BINS.map(([, , l], i) => (
        <div key={l} className="hb">
          <span className="hc">{counts[i] || ''}</span>
          <div className="hbar"><i style={{ height: (counts[i] / max) * 100 + '%', animationDelay: i * 50 + 'ms' }} /></div>
          <span className="hl">{l}</span>
          <span className="hs">{counts[i] ? short(sums[i]) : ''}</span>
        </div>
      ))}
    </div>
  )
}

/** Running total of spending against the budget's straight-line pace for the month. */
export function Cumulative({ daily, budget, todayIndex }: { daily: number[]; budget: number; todayIndex: number }) {
  const W = 340, H = 140, B = 16
  let run = 0
  const cum = daily.map(v => (run += v))
  const shown = cum.slice(0, todayIndex + 1)
  const max = Math.max(1, budget, ...cum)
  const x = (i: number) => (i / Math.max(1, daily.length - 1)) * (W - 8) + 4
  const y = (v: number) => H - B - (v / max) * (H - B - 10)
  const over = budget > 0 && shown[shown.length - 1] > (budget * (todayIndex + 1)) / daily.length
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="মাসের মোট খরচ বনাম বাজেট">
        {budget > 0 && <line className="pace-l" x1={x(0)} y1={y(0)} x2={x(daily.length - 1)} y2={y(budget)} />}
        {budget > 0 && <line className="grid" x1={0} x2={W} y1={y(budget)} y2={y(budget)} />}
        {shown.length > 0 && <path className={'cum-a' + (over ? ' over' : '')} d={`M${x(0)},${y(0)} ` + shown.map((v, i) => `L${x(i)},${y(v)}`).join(' ') + ` L${x(shown.length - 1)},${y(0)} Z`} />}
        {shown.length > 0 && <polyline className={'cum-l' + (over ? ' over' : '')} points={shown.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />}
        {shown.length > 0 && <circle cx={x(shown.length - 1)} cy={y(shown[shown.length - 1])} r="4" className={'cum-d' + (over ? ' over' : '')} />}
        <text x={4} y={H - 3} className="ax">১</text><text x={W - 4} y={H - 3} className="ax" textAnchor="end">{daily.length}</text>
      </svg>
      <div className="chart-read"><span className="muted">{budget > 0 ? (over ? 'বাজেটের গতির চেয়ে বেশি খরচ হচ্ছে' : 'বাজেটের গতির মধ্যে আছেন') + ` · বাজেট ${fmt(budget)}` : 'এই মাসের বাজেট নেই'}</span></div>
    </div>
  )
}
