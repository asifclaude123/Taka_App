import { useContext, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BarChart3, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { db, todayISO, type Txn } from './db'
import { fmt, monthLabel } from './lib'
import { daysInMonth, groupOf, spendByCategory } from './ledger'
import TxnRow, { NamesCtx } from './TxnRow'
import { BarTrend, Cumulative, Donut, Histogram, PALETTE, shortTaka } from './charts'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'

type Mode = 'day' | 'week' | 'month' | 'custom'
const MODES: [Mode, string][] = [['day', 'দৈনিক'], ['week', 'সাপ্তাহিক'], ['month', 'মাসিক'], ['custom', 'কাস্টম']]
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d) }
const diffDays = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00') - Date.parse(a + 'T00:00:00')) / 864e5)
const weekStart = (s: string) => addDays(s, -((new Date(s + 'T00:00:00').getDay() + 1) % 7)) // weeks start on Saturday
const nice = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
const WEEK = ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র']

function range(mode: Mode, anchor: string, from: string, to: string): [string, string] {
  if (mode === 'day') return [anchor, anchor]
  if (mode === 'week') { const s = weekStart(anchor); return [s, addDays(s, 6)] }
  if (mode === 'month') { const m = anchor.slice(0, 7); return [m + '-01', `${m}-${String(daysInMonth(m)).padStart(2, '0')}`] }
  return from <= to ? [from, to] : [to, from]
}

/** Reports for a day, a week, a month or any dates: totals with change, trend, categories, sizes, accounts. */
export default function ReportsSheet({ onClose, onEdit }: { onClose: () => void; onEdit: (t: Txn) => void }) {
  const drag = useDragClose(onClose)
  const n = useContext(NamesCtx)
  const today = todayISO()
  const [mode, setMode] = useState<Mode>('month')
  const [anchor, setAnchor] = useState(today)
  const [from, setFrom] = useState(addDays(today, -29))
  const [to, setTo] = useState(today)
  const [showAll, setShowAll] = useState(false)
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const plans = useLiveQuery(() => db.plans.toArray(), []) ?? []
  const lines = useLiveQuery(() => db.lines.toArray(), []) ?? []

  const [a, b] = range(mode, anchor, from, to)
  const len = diffDays(a, b) + 1
  const pa = addDays(a, -len), pb = addDays(a, -1)
  const inR = (t: Txn, x: string, y: string) => t.date >= x && t.date <= y
  const cur = useMemo(() => all.filter(t => inR(t, a, b)), [all, a, b])
  const prev = useMemo(() => all.filter(t => inR(t, pa, pb)), [all, pa, pb])
  const sum = (ts: Txn[], ty: Txn['type']) => ts.filter(t => t.type === ty).reduce((s, t) => s + t.amount, 0)
  const spent = sum(cur, 'expense'), income = sum(cur, 'income'), pSpent = sum(prev, 'expense')
  const daysGone = Math.max(1, Math.min(len, diffDays(a, today) + 1))
  const delta = pSpent ? Math.round(((spent - pSpent) / pSpent) * 100) : null

  // buckets: days (≤ 62 days) or months
  const byMonth = len > 62
  const buckets = useMemo(() => {
    if (mode === 'day') { // the 14 days up to the chosen day
      return Array.from({ length: 14 }, (_, i) => { const d = addDays(a, i - 13); return { label: String(Number(d.slice(8))), value: all.filter(t => t.type === 'expense' && t.date === d).reduce((s, t) => s + t.amount, 0), sub: nice(d) } })
    }
    if (!byMonth) return Array.from({ length: len }, (_, i) => { const d = addDays(a, i); return { label: mode === 'week' ? WEEK[i] : String(Number(d.slice(8))), value: cur.filter(t => t.type === 'expense' && t.date === d).reduce((s, t) => s + t.amount, 0), sub: nice(d) } })
    const ms: string[] = []; for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = iso(new Date(+m.slice(0, 4), +m.slice(5) , 1)).slice(0, 7)) ms.push(m)
    return ms.map(m => ({ label: monthLabel(m).slice(0, 3), value: cur.filter(t => t.type === 'expense' && t.date.startsWith(m)).reduce((s, t) => s + t.amount, 0), sub: monthLabel(m) }))
  }, [mode, a, b, len, cur, all, byMonth])
  const prevAvg = mode === 'day' ? Math.round(all.filter(t => t.type === 'expense' && t.date >= addDays(a, -30) && t.date < a).reduce((s, t) => s + t.amount, 0) / 30) : 0

  const cats = useMemo(() => spendByCategory(cur, id => (id ? n.lines.get(id)?.name : undefined)), [cur, n])
  const amounts = cur.filter(t => t.type === 'expense').map(t => t.amount)
  const byAcc = useMemo(() => {
    const m = new Map<string, number>()
    for (const t of cur) if (t.type === 'expense') m.set(t.accountId, (m.get(t.accountId) ?? 0) + t.amount)
    return [...m.entries()].map(([id, v]) => ({ name: n.accounts.get(id)?.name ?? '?', v, g: groupOf(n.accounts.get(id)) })).sort((x, y) => y.v - x.v)
  }, [cur, n])
  const biggest = cur.filter(t => t.type === 'expense').sort((x, y) => y.amount - x.amount).slice(0, showAll ? 20 : 5)

  // month only: budget pace and calendar
  const month = a.slice(0, 7)
  const plan = plans.find(p => p.month === month)
  const budget = plan ? lines.filter(l => l.planId === plan.id).reduce((s, l) => s + l.amount, 0) : 0
  const daily = mode === 'month' ? buckets.map(x => x.value) : []
  const todayIdx = month === today.slice(0, 7) ? Number(today.slice(8)) - 1 : today > b ? daily.length - 1 : -1

  const step = (d: number) => {
    haptic('tick'); setShowAll(false)
    if (mode === 'day') setAnchor(x => addDays(x, d))
    else if (mode === 'week') setAnchor(x => addDays(x, 7 * d))
    else setAnchor(x => { const dt = new Date(x.slice(0, 7) + '-01T00:00:00'); dt.setMonth(dt.getMonth() + d); return iso(dt) })
  }
  const title = mode === 'day' ? (a === today ? 'আজ' : nice(a)) : mode === 'week' ? `${nice(a)} – ${nice(b)}` : mode === 'month' ? monthLabel(month) : `${nice(a)} – ${nice(b)}`
  const atEnd = b >= today

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet tall reports" {...drag} role="dialog" aria-label="রিপোর্ট">
        <div className="grab" />
        <div className="sheet-head">
          <span className="iconbtn big"><BarChart3 size={20} /></span>
          <h3 style={{ flex: 1, textAlign: 'center' }}>রিপোর্ট</h3>
          <button className="iconbtn big press" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll">
          <div className="themeseg four" style={{ ['--i' as string]: MODES.findIndex(m => m[0] === mode) }}>
            <span className="thumb" aria-hidden />
            {MODES.map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => { haptic('tick'); setMode(k); setAnchor(today); setShowAll(false) }}>{l}</button>)}
          </div>
          {mode !== 'custom' ? (
            <div className="monthbar">
              <button className="iconbtn press" onClick={() => step(-1)} aria-label="আগে"><ChevronLeft size={20} /></button>
              <b>{title}</b>
              <button className="iconbtn press" onClick={() => step(1)} aria-label="পরে" disabled={atEnd}><ChevronRight size={20} /></button>
            </div>
          ) : (
            <div className="custom-range">
              <label>থেকে<input type="date" value={from} max={today} onChange={e => setFrom(e.target.value || from)} /></label>
              <label>পর্যন্ত<input type="date" value={to} max={today} onChange={e => setTo(e.target.value || to)} /></label>
              <div className="chips nowrap">{[[7, '৭ দিন'], [30, '৩০ দিন'], [90, '৩ মাস'], [365, '১ বছর']].map(([d, l]) => <button key={d} className="chip sm" onClick={() => { setFrom(addDays(today, -(+d - 1))); setTo(today) }}>{l}</button>)}</div>
            </div>
          )}

          <div className="kpis">
            <div className="kpi main"><span>খরচ</span><b>{fmt(spent)}</b>{delta !== null && <em className={delta > 0 ? 'up' : 'down'}>{delta > 0 ? '▲' : '▼'} {Math.abs(delta)}% আগের তুলনায়</em>}</div>
            <div className="kpi"><span>আয়</span><b className="pos">{fmt(income)}</b></div>
            <div className="kpi"><span>নেট</span><b className={income - spent >= 0 ? 'pos' : 'neg'}>{fmt(income - spent)}</b></div>
            <div className="kpi"><span>{mode === 'day' ? '৩০ দিনের দৈনিক গড়' : 'দিনে গড় খরচ'}</span><b>{fmt(mode === 'day' ? prevAvg : Math.round(spent / daysGone))}</b></div>
            <div className="kpi"><span>লেনদেন</span><b>{cur.length}টা</b></div>
          </div>

          <div className="eyebrow"><span>{mode === 'day' ? 'শেষ ১৪ দিন' : byMonth ? 'মাসভিত্তিক খরচ' : 'দিনভিত্তিক খরচ'}</span><span className="muted">ট্যাপ করে দেখুন</span></div>
          <div className="card cardpad"><BarTrend data={buckets} avg={mode === 'day' ? prevAvg : 0} highlight={mode === 'day' ? 13 : undefined} upto={mode === 'day' || byMonth ? undefined : Math.max(0, Math.min(len - 1, diffDays(a, today)))} /></div>

          {mode === 'month' && (<>
            <div className="eyebrow"><span>মাসের মোট বনাম বাজেট</span></div>
            <div className="card cardpad"><Cumulative daily={daily} budget={budget} todayIndex={todayIdx} /></div>
          </>)}

          {mode === 'month' && (<>
            <div className="eyebrow"><span>ক্যালেন্ডার</span><span className="muted" style={{ fontSize: 12 }}>দিনে ট্যাপ করে সেদিনের রিপোর্ট</span></div>
            <div className="card cal">
              {WEEK.map(w => <div key={w} className="wd">{w}</div>)}
              {Array.from({ length: (new Date(month + '-01T00:00:00').getDay() + 1) % 7 }, (_, i) => <div key={'b' + i} />)}
              {buckets.map((d, i) => {
                const date = `${month}-${String(i + 1).padStart(2, '0')}`
                const mx = Math.max(1, ...buckets.map(x => x.value))
                const lvl = d.value ? Math.min(4, Math.ceil((d.value / mx) * 4)) : 0
                return (
                  <button key={date} className={`cd l${lvl}${date === today ? ' now' : ''}`} disabled={date > today} onClick={() => { haptic('tick'); setMode('day'); setAnchor(date) }} aria-label={`${i + 1} তারিখ, ${fmt(d.value)}`}>
                    <span className="dn">{i + 1}</span>{d.value > 0 && <span className="da">{shortTaka(d.value)}</span>}
                  </button>
                )
              })}
            </div>
          </>)}

          <div className="eyebrow"><span>খাতভিত্তিক</span><span className="num">{fmt(spent)}</span></div>
          <div className="card cardpad"><Donut items={cats} /></div>

          <div className="eyebrow"><span>খরচের আকার (কতগুলো খরচ কত টাকার)</span></div>
          <div className="card cardpad"><Histogram amounts={amounts} /></div>

          {byAcc.length > 0 && (<>
            <div className="eyebrow"><span>কোন অ্যাকাউন্ট থেকে</span></div>
            <div className="card list">
              {byAcc.map((x, i) => (
                <div key={x.name} className="catrow">
                  <div className="r"><span className="t1">{x.name}</span><span className="num">{fmt(x.v)}</span></div>
                  <div className="bar"><i style={{ width: (x.v / Math.max(1, spent)) * 100 + '%', background: PALETTE[i % PALETTE.length] }} /></div>
                </div>
              ))}
            </div>
          </>)}

          <div className="eyebrow"><span>সবচেয়ে বড় খরচ</span>{cur.filter(t => t.type === 'expense').length > 5 && <button onClick={() => setShowAll(v => !v)}>{showAll ? 'কম দেখুন' : 'আরও'}</button>}</div>
          <div className="card list">
            {biggest.map(t => <TxnRow key={t.id} t={t} showDate onClick={() => onEdit(t)} />)}
            {!biggest.length && <div className="empty">এই সময়ে কোনো খরচ নেই।</div>}
          </div>
          <p className="foot">শুধু আয় আর খরচ ধরা হয়েছে; ট্রান্সফার, সেভিংসে জমা, ধার আর প্রফিট এখানে নেই।</p>
        </div>
      </div>
    </>
  )
}
