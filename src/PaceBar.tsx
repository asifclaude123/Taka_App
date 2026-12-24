import { budgetPace } from './ledger'
import { fmt } from './lib'
import { todayISO } from './db'

/** Budget bar with a "today" marker, and a line saying how much can be spent per day for the rest of the month. */
export function PaceBar({ alloc, used, month }: { alloc: number; used: number; month: string }) {
  const p = budgetPace(alloc, used, month, todayISO())
  const pct = alloc ? Math.min(100, (used / alloc) * 100) : 0
  const over = used > alloc
  return (
    <div className="pace">
      <div className={'bar' + (over ? ' over' : p?.fast ? ' fast' : '')}>
        <i style={{ width: pct + '%' }} />
        {p && <span className="today" style={{ left: p.todayPct + '%' }} aria-hidden />}
      </div>
    </div>
  )
}

export function paceText(alloc: number, used: number, month: string) {
  const p = budgetPace(alloc, used, month, todayISO())
  if (!p) return ''
  if (used >= alloc) return 'এ মাসের বাজেট শেষ'
  return `দিনে ${fmt(p.perDay)} করে খরচ করা যাবে · ${p.daysLeft} দিন বাকি`
}
