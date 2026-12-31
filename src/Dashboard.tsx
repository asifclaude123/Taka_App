import { useContext, useMemo } from 'react'
import { ArrowDownRight, ArrowUpRight, PiggyBank, Target } from 'lucide-react'
import type { BudgetLine, Txn } from './db'
import { daysInMonth, spendByCategory } from './ledger'
import { fmt } from './lib'
import { NamesCtx } from './TxnRow'
import { PALETTE } from './charts'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const addDays = (s: string, n: number) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d) }
const WEEK = ['শ', 'র', 'সো', 'ম', 'বু', 'বৃ', 'শু']

/** The numbers that help decide today: today's room, this week vs last, where the money goes, savings and budget health. */
export default function Dashboard({ all, today, budgetLines, budgetMonth, mask, onReports, onBudget }: {
  all: Txn[]; today: string; budgetLines: BudgetLine[]; budgetMonth: string; mask: (p: number) => string; onReports: () => void; onBudget: () => void
}) {
  const n = useContext(NamesCtx)
  const tk = (p: number) => Math.round(p / 100) * 100 // whole taka on the dashboard
  const exp = useMemo(() => all.filter(t => t.type === 'expense'), [all])
  const spentOn = (d: string) => exp.filter(t => t.date === d).reduce((s, t) => s + t.amount, 0)
  const month = today.slice(0, 7)
  const monthExp = exp.filter(t => t.date.startsWith(month))
  const spentMonth = monthExp.reduce((s, t) => s + t.amount, 0)
  const todaySpent = spentOn(today)

  // 1. today's room
  const budgetOn = budgetMonth === month && budgetLines.length > 0
  const alloc = budgetLines.reduce((s, l) => s + l.amount, 0)
  const day = Number(today.slice(8)), dim = daysInMonth(month), daysLeft = dim - day + 1
  const avg30 = tk(exp.filter(t => t.date >= addDays(today, -30) && t.date < today).reduce((s, t) => s + t.amount, 0) / 30)
  const limit = budgetOn && alloc > 0 ? Math.max(0, tk(Math.floor((alloc - (spentMonth - todaySpent)) / daysLeft))) : avg30
  const room = limit - todaySpent
  const pct = limit > 0 ? Math.min(1, todaySpent / limit) : todaySpent > 0 ? 1 : 0
  const R = 38, C = 2 * Math.PI * R

  // 2. this week (from Saturday) vs the same days last week
  const wStart = addDays(today, -((new Date(today + 'T00:00:00').getDay() + 1) % 7))
  const wDays = Array.from({ length: 7 }, (_, i) => addDays(wStart, i))
  const thisWeek = wDays.filter(d => d <= today).reduce((s, d) => s + spentOn(d), 0)
  const lastWeek = wDays.filter(d => d <= today).reduce((s, d) => s + spentOn(addDays(d, -7)), 0)
  const wDelta = lastWeek ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null
  const wMax = Math.max(1, ...wDays.map(spentOn))

  // 3. top categories this month + 14 days
  const cats = spendByCategory(monthExp, id => (id ? n.lines.get(id)?.name : undefined)).slice(0, 4)
  const d14 = Array.from({ length: 14 }, (_, i) => spentOn(addDays(today, i - 13)))
  const m14 = Math.max(1, ...d14), a14 = d14.reduce((s, v) => s + v, 0) / 14
  const W = 300, H = 70
  const px = (i: number) => (i / 13) * W, py = (v: number) => H - 4 - (v / m14) * (H - 12)
  const line = d14.map((v, i) => `${px(i)},${py(v)}`).join(' ')

  // 4. savings rate and budget health
  const incomeMonth = all.filter(t => t.type === 'income' && t.date.startsWith(month)).reduce((s, t) => s + t.amount, 0)
  const rate = incomeMonth > 0 ? Math.round(((incomeMonth - spentMonth) / incomeMonth) * 100) : null
  const usedBy = new Map<string, number>()
  for (const t of monthExp) if (t.budgetLineId) usedBy.set(t.budgetLineId, (usedBy.get(t.budgetLineId) ?? 0) + t.amount)
  const over = budgetOn ? budgetLines.filter(l => l.amount > 0 && (usedBy.get(l.id) ?? 0) > l.amount) : []
  const near = budgetOn ? budgetLines.filter(l => l.amount > 0 && (usedBy.get(l.id) ?? 0) >= l.amount * 0.8 && (usedBy.get(l.id) ?? 0) <= l.amount) : []
  const usedPct = budgetOn && alloc ? Math.round((budgetLines.reduce((s, l) => s + (usedBy.get(l.id) ?? 0), 0) / alloc) * 100) : null

  return (
    <div className="dash">
      <button className="dcard today press rise" style={{ ['--d' as string]: '0ms' }} onClick={onReports}>
        <svg viewBox="0 0 100 100" className="ring" aria-hidden>
          <circle cx="50" cy="50" r={R} className="ring-bg" />
          <circle cx="50" cy="50" r={R} className={'ring-fg' + (room < 0 ? ' over' : pct > 0.8 ? ' warm' : '')} strokeDasharray={`${pct * C} ${C}`} transform="rotate(-90 50 50)" />
        </svg>
        <div className="ringtxt"><b>{Math.round(pct * 100)}%</b><span>আজ</span></div>
        <div className="dt">
          <span className="lbl">আজকের খরচ</span>
          <b className="big2">{mask(todaySpent)}</b>
          <span className="sub">{budgetOn ? 'আজকের সীমা' : '৩০ দিনের দৈনিক গড়'} {mask(limit)}</span>
          <span className={'pill2 ' + (room < 0 ? 'bad' : 'good')}>{room >= 0 ? `আর ${mask(room)} খরচ করা যাবে` : `সীমার চেয়ে ${mask(-room)} বেশি`}</span>
        </div>
      </button>

      <div className="dgrid">
        <button className="dcard press rise" style={{ ['--d' as string]: '60ms' }} onClick={onReports}>
          <span className="lbl">এ সপ্তাহ</span>
          <b className="mid">{mask(thisWeek)}</b>
          {wDelta !== null ? <span className={'delta ' + (wDelta > 0 ? 'up' : 'down')}>{wDelta > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(wDelta)}% {wDelta > 0 ? 'বেশি' : 'কম'}, গত সপ্তাহের তুলনায়</span> : <span className="delta">গত সপ্তাহে খরচ নেই</span>}
          <div className="wbars">{wDays.map((d, i) => <i key={d} className={d === today ? 'now' : d > today ? 'fut' : ''} style={{ height: Math.max(6, (spentOn(d) / wMax) * 100) + '%' }} title={WEEK[i]} />)}</div>
          <div className="wlbl">{WEEK.map((w, i) => <span key={i}>{w}</span>)}</div>
        </button>
        <button className="dcard press rise" style={{ ['--d' as string]: '120ms' }} onClick={onBudget}>
          <span className="lbl">{rate !== null ? 'সঞ্চয়ের হার' : 'বাজেট'}</span>
          {rate !== null ? <b className={'mid ' + (rate >= 20 ? 'pos' : rate < 0 ? 'neg' : '')}>{rate}%</b> : <b className="mid">{usedPct !== null ? usedPct + '%' : '—'}</b>}
          <span className="sub">{rate !== null ? 'এ মাসের আয়ের যতটা বাঁচল' : 'বাজেটের কতটা খরচ হলো'}</span>
          <div className="health">
            <span><Target size={13} />{usedPct !== null ? `বাজেট ${usedPct}% খরচ` : 'বাজেট শুরু হবে'}</span>
            {over.length > 0 && <span className="bad">{over.length}টা খাত সীমা ছাড়িয়েছে</span>}
            {!over.length && near.length > 0 && <span className="warm">{near.length}টা খাত সীমার কাছে</span>}
            {!over.length && !near.length && usedPct !== null && <span className="good"><PiggyBank size={13} />সব খাত সীমার মধ্যে</span>}
          </div>
        </button>
      </div>

      <button className="dcard press rise" style={{ ['--d' as string]: '180ms' }} onClick={onReports}>
        <div className="dhead"><span className="lbl">শেষ ১৪ দিন</span><span className="sub">দৈনিক গড় {mask(tk(a14))}</span></div>
        <svg viewBox={`0 0 ${W} ${H}`} className="spark" preserveAspectRatio="none" aria-hidden>
          <defs><linearGradient id="sp-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--expense)" stopOpacity=".35" /><stop offset="1" stopColor="var(--expense)" stopOpacity="0" /></linearGradient></defs>
          <path d={`M0,${H} L${line.replace(/ /g, ' L')} L${W},${H} Z`} fill="url(#sp-g)" />
          <polyline points={line} className="sp-l" />
          <line x1="0" x2={W} y1={py(a14)} y2={py(a14)} className="sp-a" />
          <circle cx={px(13)} cy={py(d14[13])} r="3.5" className="sp-d" />
        </svg>
        <div className="dhead" style={{ marginTop: 10 }}><span className="lbl">এ মাসে কোথায় বেশি যাচ্ছে</span><span className="sub">{mask(spentMonth)}</span></div>
        <div className="topcats">
          {cats.map((c, i) => (
            <div key={c.name} className="tc">
              <span className="tn"><i style={{ background: PALETTE[i] }} />{c.name}</span>
              <span className="tv">{mask(c.amount)}</span>
              <div className="tb"><i style={{ width: (c.amount / Math.max(1, spentMonth)) * 100 + '%', background: PALETTE[i] }} /></div>
            </div>
          ))}
          {!cats.length && <span className="sub">এ মাসে এখনো খরচ নেই।</span>}
        </div>
      </button>
    </div>
  )
}

export { fmt }
