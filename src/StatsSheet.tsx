import { useContext, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BarChart3, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { db, shiftMonth, todayISO, type Txn } from './db'
import { fmt, monthLabel } from './lib'
import { monthTotals, spendByCategory, spendByDay } from './ledger'
import TxnRow, { NamesCtx } from './TxnRow'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'

const WEEK = ['শনি', 'রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র'] // the week starts on Saturday here
const short = (p: number) => { const t = p / 100; return t >= 100000 ? (t / 100000).toFixed(1).replace(/\.0$/, '') + 'L' : t >= 1000 ? (t / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(t)) }

/** Read-only summary of a month: where the money went, a calendar of daily spending, and the last 6 months. */
export default function StatsSheet({ onClose, onEdit }: { onClose: () => void; onEdit: (t: Txn) => void }) {
  const drag = useDragClose(onClose)
  const n = useContext(NamesCtx)
  const today = todayISO()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [day, setDay] = useState<string | null>(null)
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []

  const mt = useMemo(() => all.filter(t => t.date.startsWith(month)), [all, month])
  const income = mt.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const spent = mt.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const cats = useMemo(() => spendByCategory(mt, id => (id ? n.lines.get(id)?.name : undefined)), [mt, n])
  const days = useMemo(() => spendByDay(month, all), [month, all])
  const maxDay = Math.max(1, ...days.map(d => d.amount))
  const lead = (new Date(month + '-01T00:00:00').getDay() + 1) % 7 // blank cells before the 1st (Saturday first)
  const isNow = month === today.slice(0, 7)
  const daysGone = isNow ? Number(today.slice(8, 10)) : days.length
  const months = useMemo(() => Array.from({ length: 6 }, (_, i) => shiftMonth(month, i - 5)), [month])
  const trend = useMemo(() => monthTotals(months, all), [months, all])
  const maxT = Math.max(1, ...trend.flatMap(t => [t.income, t.expense]))
  const dayTxns = day ? all.filter(t => t.date === day).sort((a, b) => b.createdAt - a.createdAt) : []

  const go = (d: number) => { haptic('tick'); setDay(null); setMonth(m => shiftMonth(m, d)) }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet tall stats" {...drag} role="dialog" aria-label="হিসাব">
        <div className="grab" />
        <div className="sheet-head">
          <span className="iconbtn big"><BarChart3 size={20} /></span>
          <h3>হিসাব</h3>
          <button className="iconbtn big press" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll">
          <div className="monthbar">
            <button className="iconbtn press" onClick={() => go(-1)} aria-label="আগের মাস"><ChevronLeft size={20} /></button>
            <b>{monthLabel(month)}</b>
            <button className="iconbtn press" onClick={() => go(1)} aria-label="পরের মাস" disabled={isNow}><ChevronRight size={20} /></button>
          </div>

          <div className="stat3">
            <div><span>আয়</span><b style={{ color: 'var(--green)' }}>{fmt(income)}</b></div>
            <div><span>খরচ</span><b>{fmt(spent)}</b></div>
            <div><span>দিনে গড় খরচ</span><b>{fmt(Math.round(spent / Math.max(1, daysGone)))}</b></div>
          </div>

          <div className="eyebrow"><span>কোথায় খরচ হলো</span><span className="num">{fmt(spent)}</span></div>
          <div className="card list">
            {cats.map((c, i) => {
              const pct = spent ? (c.amount / spent) * 100 : 0
              return (
                <div key={c.name} className="catrow" style={{ animationDelay: i * 30 + 'ms' }}>
                  <div className="r"><span className="t1">{c.name}</span><span className="num">{fmt(c.amount)}</span></div>
                  <div className="bar"><i style={{ width: pct + '%' }} /></div>
                  <div className="t2">{Math.round(pct)}% · {c.count}টা খরচ</div>
                </div>
              )
            })}
            {!cats.length && <div className="empty">এই মাসে কোনো খরচ নেই।</div>}
          </div>

          <div className="eyebrow"><span>ক্যালেন্ডার</span><span className="muted" style={{ fontSize: 12 }}>দিনে ট্যাপ করে দেখুন</span></div>
          <div className="card cal">
            {WEEK.map(w => <div key={w} className="wd">{w}</div>)}
            {Array.from({ length: lead }, (_, i) => <div key={'b' + i} />)}
            {days.map(d => {
              const lvl = d.amount ? Math.min(4, Math.ceil((d.amount / maxDay) * 4)) : 0
              const future = d.date > today
              return (
                <button key={d.date} className={`cd l${lvl}${d.date === today ? ' now' : ''}${day === d.date ? ' sel' : ''}`} disabled={future}
                  onClick={() => { haptic('tick'); setDay(day === d.date ? null : d.date) }} aria-label={`${Number(d.date.slice(8))} তারিখ, ${fmt(d.amount)}`}>
                  <span className="dn">{Number(d.date.slice(8))}</span>
                  {d.amount > 0 && <span className="da">{short(d.amount)}</span>}
                </button>
              )
            })}
          </div>
          {day && (
            <div className="dayview">
              <div className="dayhead"><span>{new Date(day + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</span>
                <span className="num">−{fmt(dayTxns.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0))}</span></div>
              <div className="card list">
                {dayTxns.map(t => <TxnRow key={t.id} t={t} onClick={() => onEdit(t)} />)}
                {!dayTxns.length && <div className="empty">এই দিনে কোনো লেনদেন নেই।</div>}
              </div>
            </div>
          )}

          <div className="eyebrow"><span>শেষ ৬ মাস</span><span className="legend"><i className="in" />আয় <i className="out" />খরচ</span></div>
          <div className="card trend">
            {trend.map(t => (
              <button key={t.month} className={'tm' + (t.month === month ? ' on' : '')} onClick={() => { haptic('tick'); setDay(null); setMonth(t.month) }} aria-label={monthLabel(t.month)}>
                <div className="bars">
                  <i className="in" style={{ height: (t.income / maxT) * 100 + '%' }} />
                  <i className="out" style={{ height: (t.expense / maxT) * 100 + '%' }} />
                </div>
                <span>{monthLabel(t.month).slice(0, 3)}</span>
              </button>
            ))}
          </div>
          <p className="foot">শুধু আয় আর খরচ ধরা হয়েছে। ট্রান্সফার, সেভিংসে জমা আর প্রফিট এখানে নেই।</p>
        </div>
      </div>
    </>
  )
}
