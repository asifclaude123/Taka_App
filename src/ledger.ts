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

export type AccountGroup = 'main' | 'savings' | 'investment'
export const groupOf = (a?: Pick<Account, 'kind'>): AccountGroup =>
  a?.kind === 'savings' ? 'savings' : a?.kind === 'investment' ? 'investment' : 'main'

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
 * keeps the names of the latest plan with every amount at ৳0. Ids are derived from the old ids so two
 * phones that restart the same data end up with identical records (no duplicates after sync).
 */
export function buildRestart(s: Snapshot): Snapshot {
  const latest = [...s.plans].sort((a, b) => b.month.localeCompare(a.month))[0]
  const planId = `plan-${BUDGET_START}`
  const rid = (id: string) => `r${RESET_EPOCH}-${id}`
  const incomes = latest ? s.incomes.filter(i => i.planId === latest.id).map(i => ({ ...i, id: rid(i.id), planId, expected: 0 })) : []
  const groups = latest ? s.groups.filter(g => g.planId === latest.id).map(g => ({ ...g, id: rid(g.id), planId })) : []
  const groupIds = new Set(latest ? s.groups.filter(g => g.planId === latest.id).map(g => g.id) : [])
  const lines = latest ? s.lines.filter(l => l.planId === latest.id && groupIds.has(l.groupId)).map(l => ({ ...l, id: rid(l.id), planId, groupId: rid(l.groupId), amount: 0 })) : []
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
