// Pure money logic, kept free of the database so it can be unit-tested.
import type { Account, BudgetGroup, BudgetLine, IncomeSource, MonthPlan, Origin, Txn } from './db'

export interface Snapshot {
  app: 'taka'
  version: number
  epoch?: number
  exportedAt: string
  accounts: Account[]
  origins: Origin[]
  plans: MonthPlan[]
  incomes: IncomeSource[]
  groups: BudgetGroup[]
  lines: BudgetLine[]
  txns: Txn[]
}

export const TABLES = ['accounts', 'origins', 'plans', 'incomes', 'groups', 'lines', 'txns'] as const

/** Bump when the whole ledger is deliberately restarted. Every phone applies a given restart once. */
export const RESET_EPOCH = 1
export const BUDGET_START = '2027-01'

export type AccountGroup = 'main' | 'savings' | 'investment' | 'loan'
export const groupOf = (a?: Pick<Account, 'kind'>): AccountGroup =>
  a?.kind === 'savings' ? 'savings' : a?.kind === 'investment' ? 'investment' : a?.kind === 'loan' ? 'loan' : 'main'

/**
 * Balance of one account.
 * income  → +amount on accountId
 * expense → −amount on accountId
 * transfer→ −amount on accountId, +amount on toAccountId
 * profit  → +amount on toAccountId only (the investment that earned it is unchanged unless the
 *           profit is reinvested, in which case toAccountId is that same investment)
 */
export function balanceOf(accountId: string, opening: number, txns: Txn[]) {
  let b = opening
  for (const t of txns) {
    if (t.type === 'income' && t.accountId === accountId) b += t.amount
    else if (t.type === 'expense' && t.accountId === accountId) b -= t.amount
    else if (t.type === 'transfer') {
      if (t.accountId === accountId) b -= t.amount
      if (t.toAccountId === accountId) b += t.amount
    } else if (t.type === 'profit' && t.toAccountId === accountId) b += t.amount
  }
  return b
}

export function groupTotal(group: AccountGroup, accounts: Account[], txns: Txn[]) {
  return accounts.filter(a => groupOf(a) === group).reduce((s, a) => s + balanceOf(a.id, a.opening, txns), 0)
}

/** Money that came into / went out of an account in a month (transfers included, profit counted as in). */
export function flowsOf(accountId: string, txns: Txn[], month: string) {
  let inn = 0, out = 0
  for (const t of txns) {
    if (!t.date.startsWith(month)) continue
    if (t.type === 'income' && t.accountId === accountId) inn += t.amount
    if ((t.type === 'transfer' || t.type === 'profit') && t.toAccountId === accountId) inn += t.amount
    if ((t.type === 'expense' || t.type === 'transfer') && t.accountId === accountId) out += t.amount
  }
  return { inn, out }
}

// ---------- investments ----------
export type ProfitEvery = 'monthly' | 'quarterly' | 'half' | 'yearly' | 'maturity'
export const PROFIT_EVERY_LABEL: Record<ProfitEvery, string> = {
  monthly: 'প্রতি মাসে', quarterly: 'প্রতি ৩ মাসে', half: 'প্রতি ৬ মাসে', yearly: 'প্রতি বছরে', maturity: 'মেয়াদ শেষে',
}
const STEP: Record<Exclude<ProfitEvery, 'maturity'>, number> = { monthly: 1, quarterly: 3, half: 6, yearly: 12 }

const pad = (n: number) => String(n).padStart(2, '0')
/** Add months to an ISO date, clamping the day to the month's length (31 Jan + 1 → 28/29 Feb). */
export function addMonths(iso: string, n: number) {
  const [y, m, d] = iso.split('-').map(Number)
  const total = (y * 12 + (m - 1)) + n
  const ny = Math.floor(total / 12), nm = total % 12 + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${pad(nm)}-${pad(Math.min(d, last))}`
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5)

/** Next date (strictly after `today`) a profit is due, or undefined when none is left. */
export function nextProfitDate(inv: { startDate: string; maturityDate?: string; profitEvery?: ProfitEvery }, today: string) {
  if (!inv.profitEvery) return undefined
  if (inv.profitEvery === 'maturity') return inv.maturityDate && inv.maturityDate >= today ? inv.maturityDate : undefined
  const step = STEP[inv.profitEvery]
  for (let k = 1; k < 1200; k++) {
    const d = addMonths(inv.startDate, step * k)
    if (inv.maturityDate && d > inv.maturityDate) return undefined
    if (d >= today) return d
  }
  return undefined
}

/** Rough profit for one payout period at the given yearly rate (simple interest). */
export function estProfitPerPeriod(balance: number, ratePct?: number, every?: ProfitEvery, startDate?: string, maturityDate?: string) {
  if (!ratePct || !every || balance <= 0) return 0
  const months = every === 'maturity'
    ? (startDate && maturityDate ? Math.max(0, daysBetween(startDate, maturityDate)) / 365 * 12 : 12)
    : STEP[every]
  return Math.round(balance * (ratePct / 100) * (months / 12) / 100) * 100 // whole taka: it is only an estimate
}

const dayInMonth = (ym: string, day: number) => {
  const last = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate()
  return `${ym}-${pad(Math.min(day, last))}`
}
/** Next installment date (on or after today) for a monthly installment day. */
export function nextInstallmentDate(day: number, today: string) {
  const here = dayInMonth(today.slice(0, 7), day)
  return here >= today ? here : dayInMonth(addMonths(today.slice(0, 7) + '-01', 1).slice(0, 7), day)
}

// ---------- restart ----------
/**
 * Restart the ledger: no transactions, every balance ৳0, and one budget plan for BUDGET_START that
 * copies the latest plan (names and budget amounts). Ids are derived from the old ids so two
 * phones that restart the same data end up with identical records (no duplicates after sync).
 */
export function buildRestart(s: Snapshot): Snapshot {
  const latest = [...s.plans].sort((a, b) => b.month.localeCompare(a.month))[0]
  const planId = `plan-${BUDGET_START}`
  const rid = (id: string) => `r${RESET_EPOCH}-${id}`
  const incomes = latest ? s.incomes.filter(i => i.planId === latest.id).map(i => ({ ...i, id: rid(i.id), planId })) : []
  const groups = latest ? s.groups.filter(g => g.planId === latest.id).map(g => ({ ...g, id: rid(g.id), planId })) : []
  const groupIds = new Set(latest ? s.groups.filter(g => g.planId === latest.id).map(g => g.id) : [])
  const lines = latest ? s.lines.filter(l => l.planId === latest.id && groupIds.has(l.groupId)).map(l => ({ ...l, id: rid(l.id), planId, groupId: rid(l.groupId) })) : []
  return {
    ...s,
    epoch: RESET_EPOCH,
    accounts: s.accounts.map(a => ({ ...a, opening: 0 })),
    plans: [{ id: planId, month: BUDGET_START, createdAt: 0 }],
    incomes, groups, lines,
    txns: [],
  }
}

// ---------- sync merge ----------
/**
 * Both phones changed things since the last sync. Keep every record from both; for a record both
 * have, the local one wins except transactions, where the newer edit wins. Two plans for the same
 * month (made on different phones) become one: the remote plan is kept and local items move into it.
 */
export function mergeSnapshots(remote: Snapshot, local: Snapshot): Snapshot {
  const out: Snapshot = { ...local, epoch: Math.max(remote.epoch ?? 0, local.epoch ?? 0) }
  // plans first: map local plan ids onto remote ones that cover the same month
  const remotePlanByMonth = new Map(remote.plans.map(p => [p.month, p]))
  const planRemap = new Map<string, string>()
  for (const p of local.plans) {
    const r = remotePlanByMonth.get(p.month)
    if (r && r.id !== p.id) planRemap.set(p.id, r.id)
  }
  const fixPlan = <T extends { planId: string }>(x: T): T => (planRemap.has(x.planId) ? { ...x, planId: planRemap.get(x.planId)! } : x)
  const localFixed = {
    ...local,
    plans: local.plans.filter(p => !planRemap.has(p.id)),
    incomes: local.incomes.map(fixPlan),
    groups: local.groups.map(fixPlan),
    lines: local.lines.map(fixPlan),
  }
  for (const t of TABLES) {
    const m = new Map<string, { id: string }>()
    for (const r of remote[t] as { id: string }[]) m.set(r.id, r)
    for (const l of localFixed[t] as { id: string }[]) {
      const r = m.get(l.id)
      if (t === 'txns' && r && (r as Txn).updatedAt > (l as Txn).updatedAt) continue
      m.set(l.id, l)
    }
    ;(out as unknown as Record<string, unknown>)[t] = [...m.values()]
  }
  // a month must have exactly one plan
  const seen = new Set<string>()
  out.plans = out.plans.filter(p => (seen.has(p.month) ? false : (seen.add(p.month), true)))
  return out
}

/** What a phone should do when it pulls a snapshot from the cloud. */
export function pullDecision(remoteEpoch: number, localEpoch: number, localDirty: boolean): 'replace' | 'merge' | 'keep-local' {
  if (remoteEpoch > localEpoch) return 'replace'   // the cloud restarted: drop this phone's old world
  if (remoteEpoch < localEpoch) return 'keep-local' // this phone restarted: its data replaces the cloud
  return localDirty ? 'merge' : 'replace'
}

// ---------- budget pace ----------
export const daysInMonth = (month: string) => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate() }

/**
 * How a budget is going this month: how much can be spent per day from today (today included),
 * where today sits on the month (for the marker on the bar), and whether spending is ahead of the
 * month's pace. null for any month other than today's.
 */
export function budgetPace(alloc: number, used: number, month: string, today: string) {
  if (today.slice(0, 7) !== month || alloc <= 0) return null
  const dim = daysInMonth(month)
  const day = Number(today.slice(8, 10))
  const daysLeft = dim - day + 1
  const left = alloc - used
  return {
    daysLeft,
    perDay: left > 0 ? Math.floor(left / daysLeft) : 0,
    todayPct: (day / dim) * 100,
    fast: used > (alloc * day) / dim, // spent more than the share of days gone by
  }
}

// ---------- loans (one account per person) ----------
/** Positive: the person owes you. Negative: you owe them. */
export const loanBalance = (a: Account, txns: Txn[]) => balanceOf(a.id, a.opening, txns)

// ---------- spending summary ----------
export interface DaySpend { date: string; amount: number }
/** Expense total per day of a month, every day listed (0 when nothing was spent). */
export function spendByDay(month: string, txns: Txn[]): DaySpend[] {
  const m = new Map<string, number>()
  for (const t of txns) if (t.type === 'expense' && t.date.startsWith(month)) m.set(t.date, (m.get(t.date) ?? 0) + t.amount)
  return Array.from({ length: daysInMonth(month) }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`
    return { date, amount: m.get(date) ?? 0 }
  })
}

/** Income and expense per month for the months given (oldest first). */
export function monthTotals(months: string[], txns: Txn[]) {
  return months.map(month => {
    let income = 0, expense = 0
    for (const t of txns) if (t.date.startsWith(month)) { if (t.type === 'income') income += t.amount; else if (t.type === 'expense') expense += t.amount }
    return { month, income, expense }
  })
}

/** Expense per category name (budget line name, or "Unplanned"), biggest first. */
export function spendByCategory(txns: Txn[], lineName: (id?: string) => string | undefined) {
  const m = new Map<string, { amount: number; count: number }>()
  for (const t of txns) if (t.type === 'expense') {
    const k = lineName(t.budgetLineId) ?? 'Unplanned'
    const cur = m.get(k) ?? { amount: 0, count: 0 }
    m.set(k, { amount: cur.amount + t.amount, count: cur.count + 1 })
  }
  return [...m.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.amount - a.amount)
}

// ---------- CSV ----------
const csvCell = (v: string | number | undefined) => { const s = v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
export function toCSV(rows: (string | number | undefined)[][]) { return rows.map(r => r.map(csvCell).join(',')).join('\r\n') }

// ---------- bills ----------
/** Budget items are copied every month with a "YYYY-MM:" prefix; the bill is the same across months. */
export const billKey = (lineId: string) => lineId.replace(/^(\d{4}-\d{2}:)+/, '')
const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, daysInMonth(`${y}-${String(m).padStart(2, '0')}`))).padStart(2, '0')}`
export const daysBetweenISO = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)

export interface DueBill { key: string; lineId: string; name: string; amount: number; due: string; daysLeft: number; every: 'month' | 'year' }

/**
 * The next unpaid due date of every bill. A monthly bill counts as paid for a month when an
 * expense marked as paying it for that month exists (billFor; a yearly bill: for that year), so
 * paying a few days early still counts for the right month.
 * Bills not paid in an earlier month still show (overdue) so they are not forgotten.
 */
export function dueBills(lines: BudgetLine[], plans: { id: string; month: string }[], txns: Txn[], today: string): DueBill[] {
  const monthOfPlan = new Map(plans.map(p => [p.id, p.month]))
  // the newest version of each bill (its latest month), as long as it is still a bill there
  const latest = new Map<string, { l: BudgetLine; month: string }>()
  const first = new Map<string, string>() // first month the item was a bill: nothing is due before it
  for (const l of lines) {
    const m = monthOfPlan.get(l.planId); if (!m) continue
    const k = billKey(l.id); const cur = latest.get(k)
    if (!cur || m > cur.month) latest.set(k, { l, month: m })
    if (l.bill && (!first.has(k) || m < first.get(k)!)) first.set(k, m)
  }
  const paid = new Set<string>() // key|YYYY-MM and key|YYYY
  for (const t of txns) if (t.type === 'expense' && t.billFor && t.budgetLineId) {
    const k = billKey(t.budgetLineId); paid.add(k + '|' + t.billFor); paid.add(k + '|' + t.billFor.slice(0, 4))
  }
  const [ty, tm] = today.split('-').map(Number)
  const out: DueBill[] = []
  for (const [k, { l }] of latest) {
    const b = l.bill
    if (!b || b.amount <= 0 || b.day < 1) continue
    let due: string | null = null
    if (b.every === 'month') {
      // earliest month (from last month on) that is not paid yet
      for (let i = -1; i <= 12 && !due; i++) {
        const d = new Date(Date.UTC(ty, tm - 1 + i, 1)); const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1
        const month = `${y}-${String(m).padStart(2, '0')}`
        if (month < (first.get(k) ?? '')) continue // not a bill yet then
        if (!paid.has(k + '|' + month)) due = ymd(y, m, b.day)
      }
    } else {
      const bm = b.month ?? 1
      for (let y = ty; y <= ty + 1 && !due; y++) if (!paid.has(k + '|' + y) && ymd(y, bm, b.day).slice(0, 7) >= (first.get(k) ?? '')) due = ymd(y, bm, b.day)
    }
    if (due) out.push({ key: k, lineId: l.id, name: l.name, amount: b.amount, due, daysLeft: daysBetweenISO(today, due), every: b.every })
  }
  return out.sort((a, b) => a.due.localeCompare(b.due) || a.name.localeCompare(b.name))
}
