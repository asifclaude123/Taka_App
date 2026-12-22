import { useLiveQuery } from 'dexie-react-hooks'
import { db, monthOf, type Txn } from './db'

const nf = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
export const fmt = (paisa: number) => (paisa < 0 ? '−' : '') + `৳${nf.format(Math.abs(Math.round(paisa)) / 100)}`

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
export const dayLabel = (d: string) => {
  const dt = new Date(d + 'T00:00:00')
  return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export { balanceOf } from './ledger'
import { BUDGET_START } from './ledger'
import { todayISO } from './db'
/** Budget screens show the current month, but never a month before the budget starts. */
export const budgetMonth = () => { const m = todayISO().slice(0, 7); return m < BUDGET_START ? BUDGET_START : m }

/** Everything a screen needs about one month's plan, live. */
export function usePlanData(month: string) {
  return useLiveQuery(async () => {
    const plan = await db.plans.where('month').equals(month).first()
    const monthTxns = (await db.txns.where('date').startsWith(month).toArray())
    if (!plan) return { plan: undefined, incomes: [], groups: [], lines: [], monthTxns }
    const [incomes, groups, lines] = await Promise.all([
      db.incomes.where('planId').equals(plan.id).sortBy('order'),
      db.groups.where('planId').equals(plan.id).sortBy('order'),
      db.lines.where('planId').equals(plan.id).sortBy('order'),
    ])
    return { plan, incomes, groups, lines, monthTxns }
  }, [month])
}

export function spentByLine(txns: Txn[]) {
  const m = new Map<string, number>()
  for (const t of txns) if (t.type === 'expense') {
    const k = t.budgetLineId ?? 'unplanned'
    m.set(k, (m.get(k) ?? 0) + t.amount)
  }
  return m
}

export { monthOf }
