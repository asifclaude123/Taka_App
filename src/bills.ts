import { useEffect } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, ensurePlan, todayISO, uid } from './db'
import { BUDGET_START, billKey, dueBills, type DueBill } from './ledger'
import { sendBillsToServer } from './reminders'

/** Every bill's next unpaid due date, kept live. */
export function useBills(): DueBill[] {
  return useLiveQuery(async () => {
    const [lines, plans, txns] = await Promise.all([db.lines.toArray(), db.plans.toArray(), db.txns.where('type').equals('expense').toArray()])
    return dueBills(lines, plans, txns, todayISO())
  }, []) ?? []
}

/** Keep the server's list of upcoming bills (for push reminders) in step with the app. */
export function useBillPushSync(bills: DueBill[]) {
  useEffect(() => {
    const t = setTimeout(() => { void sendBillsToServer(bills.filter(b => b.daysLeft <= 40).map(b => ({ name: b.name, amount: b.amount, due: b.due }))) }, 1500)
    return () => clearTimeout(t)
  }, [JSON.stringify(bills)]) // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Pay a bill: an expense on the bill's budget item for the month it's paid in (so the budget
 * shows it), marked with the month the bill was due (so the bill shows as paid even if paid early).
 */
export async function payBill(b: DueBill, opt: { amount: number; accountId: string; date: string; note?: string }) {
  const m = opt.date.slice(0, 7) < BUDGET_START ? BUDGET_START : opt.date.slice(0, 7)
  const plan = await ensurePlan(m)
  let lineId = b.lineId
  if (plan) {
    const ls = await db.lines.where('planId').equals(plan.id).toArray()
    lineId = ls.find(l => billKey(l.id) === b.key)?.id ?? b.lineId
  }
  const now = Date.now()
  const id = uid()
  await db.txns.add({ id, type: 'expense', amount: opt.amount, accountId: opt.accountId, budgetLineId: lineId, billFor: b.due.slice(0, 7), date: opt.date, note: opt.note || undefined, createdAt: now, updatedAt: now })
  return id
}

// ---------- the square popup the day before ----------
const POP_KEY = 'taka-billpop'
const TWELVE_H = 12 * 3600 * 1000
/** Bills due tomorrow (or today) whose popup hasn't been shown in the last 12 hours. */
export function billsToAnnounce(bills: DueBill[], now = Date.now()) {
  let seen: Record<string, number> = {}
  try { seen = JSON.parse(localStorage.getItem(POP_KEY) ?? '{}') } catch { /* fresh */ }
  return bills.filter(b => (b.daysLeft === 1 || b.daysLeft === 0) && now - (seen[b.key + '|' + b.due] ?? 0) >= TWELVE_H)
}
export function markAnnounced(bills: DueBill[], now = Date.now()) {
  let seen: Record<string, number> = {}
  try { seen = JSON.parse(localStorage.getItem(POP_KEY) ?? '{}') } catch { /* fresh */ }
  for (const b of bills) seen[b.key + '|' + b.due] = now
  // forget old entries
  for (const k of Object.keys(seen)) if (now - seen[k] > 40 * 86400e3) delete seen[k]
  localStorage.setItem(POP_KEY, JSON.stringify(seen))
}
