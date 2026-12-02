import { useLiveQuery } from 'dexie-react-hooks'
import { db, monthOf, type Txn } from './db'

const nf = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 })
export const fmt = (paisa: number) => `৳${nf.format(Math.round(paisa) / 100)}`
export const fmtSigned = (paisa: number) => (paisa < 0 ? '−' : '') + fmt(Math.abs(paisa))

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
export const dayLabel = (d: string) => {
  const dt = new Date(d + 'T00:00:00')
  return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function balanceOf(accountId: string, opening: number, txns: Txn[]) {
  let b = opening
  for (const t of txns) {
    if (t.type === 'income' && t.accountId === accountId) b += t.amount
    if (t.type === 'expense' && t.accountId === accountId) b -= t.amount
    if (t.type === 'transfer') {
      if (t.accountId === accountId) b -= t.amount
      if (t.toAccountId === accountId) b += t.amount
    }
  }
  return b
}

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
