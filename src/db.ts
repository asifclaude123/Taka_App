import Dexie, { type Table } from 'dexie'
import { BUDGET_START, buildRestart, RESET_EPOCH, TABLES, type Snapshot } from './ledger'

export type TxnType = 'expense' | 'income' | 'transfer' | 'profit'

export interface InvestInfo {
  institution?: string
  startDate: string           // YYYY-MM-DD
  maturityDate?: string       // YYYY-MM-DD
  profitEvery?: 'monthly' | 'quarterly' | 'half' | 'yearly' | 'maturity'
  ratePct?: number            // expected yearly profit %
  installment?: number        // paisa, regular deposit (DPS)
  installmentDay?: number     // day of month 1-31
  closed?: boolean
}
export interface Account {
  id: string; name: string
  kind: 'cash' | 'mobile' | 'bank' | 'card' | 'savings' | 'investment' | 'loan' // loan = one person you lent to or borrowed from
  opening: number; order: number; archived?: boolean
  inv?: InvestInfo            // only for kind 'investment'
}
export interface Origin { id: string; name: string; order: number }
export interface MonthPlan { id: string; month: string; createdAt: number }
export interface IncomeSource { id: string; planId: string; name: string; expected: number; order: number }
export interface BudgetGroup { id: string; planId: string; name: string; order: number }
/** A budget item that is also a bill to pay on a set day (Google Drive, WiFi …). Copied to every new month with the item. */
export interface Bill { every: 'month' | 'year'; day: number; month?: number /* 1-12, yearly bills only */; amount: number /* paisa */ }
export interface BudgetLine { id: string; planId: string; groupId: string; name: string; amount: number; order: number; bill?: Bill }
export interface Txn {
  id: string
  type: TxnType
  amount: number // paisa
  accountId: string
  toAccountId?: string
  budgetLineId?: string
  billFor?: string // this expense paid a bill due in this month (YYYY-MM)
  incomeSourceId?: string
  originId?: string
  date: string // YYYY-MM-DD
  note?: string
  createdAt: number
  updatedAt: number
}

class TakaDB extends Dexie {
  accounts!: Table<Account, string>
  origins!: Table<Origin, string>
  plans!: Table<MonthPlan, string>
  incomes!: Table<IncomeSource, string>
  groups!: Table<BudgetGroup, string>
  lines!: Table<BudgetLine, string>
  txns!: Table<Txn, string>
  constructor() {
    super('taka')
    this.version(1).stores({
      accounts: 'id, order',
      origins: 'id, order',
      plans: 'id, &month',
      incomes: 'id, planId',
      groups: 'id, planId',
      lines: 'id, planId, groupId',
      txns: 'id, date, accountId, budgetLineId, incomeSourceId, type',
    })
  }
}

export const db = new TakaDB()
export const uid = () => crypto.randomUUID()
export const taka = (n: number) => Math.round(n * 100) // taka -> paisa

export const monthOf = (d: string) => d.slice(0, 7)
export const todayISO = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number)
  const d = new Date(y, mo - 1 + by, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export const SAVINGS_ID = 'savings-main'
export const isSavings = (a?: Pick<Account, 'kind'>) => a?.kind === 'savings'

/** Every install has one default savings account with a fixed id, so phones that sync never create duplicates. */
export async function ensureSavings() {
  if (await db.accounts.get(SAVINGS_ID)) return
  if ((await db.accounts.toArray()).some(a => a.kind === 'savings')) return
  await db.accounts.add({ id: SAVINGS_ID, name: 'Savings', kind: 'savings', opening: 0, order: 99 })
}

export async function seedIfEmpty() {
  if ((await db.accounts.count()) > 0) return
  await db.transaction('rw', [db.accounts, db.origins, db.plans, db.incomes, db.groups, db.lines], async () => {
    await db.accounts.bulkAdd([
      { id: uid(), name: 'Cash', kind: 'cash', opening: 0, order: 0 },
      { id: uid(), name: 'bKash', kind: 'mobile', opening: 0, order: 1 },
      { id: uid(), name: 'Nagad', kind: 'mobile', opening: 0, order: 2 },
      { id: uid(), name: 'Bank', kind: 'bank', opening: 0, order: 3 },
    ])
    await db.origins.bulkAdd(['Personal', 'Family', 'Office', 'Client', 'Gift'].map((name, order) => ({ id: uid(), name, order })))
    // Personal numbers are never shipped in code: import them from a backup file (More > Restore).
  })
}

/** Ensure a plan exists for month; copies the nearest earlier plan if missing. */
export async function ensurePlan(month: string): Promise<MonthPlan | undefined> {
  if (month < BUDGET_START) return undefined // no budget before it starts (January 2027)
  const existing = await db.plans.where('month').equals(month).first()
  if (existing) return existing
  const earlier = (await db.plans.toArray()).filter(p => p.month < month).sort((a, b) => b.month.localeCompare(a.month))[0]
  // ids are derived from the month and the copied record, so two phones that make the same month's
  // plan from the same data create identical records (no duplicates after sync)
  const plan: MonthPlan = { id: `plan-${month}`, month, createdAt: Date.now() }
  if (await db.plans.get(plan.id)) return (await db.plans.get(plan.id))!
  await db.transaction('rw', [db.plans, db.incomes, db.groups, db.lines], async () => {
    await db.plans.add(plan)
    if (!earlier) return
    const incs = await db.incomes.where('planId').equals(earlier.id).toArray()
    await db.incomes.bulkPut(incs.map(i => ({ ...i, id: `${month}:${i.id}`, planId: plan.id })))
    const gs = await db.groups.where('planId').equals(earlier.id).toArray()
    for (const g of gs) {
      const gid = `${month}:${g.id}`
      await db.groups.put({ ...g, id: gid, planId: plan.id })
      const ls = await db.lines.where('groupId').equals(g.id).toArray()
      await db.lines.bulkPut(ls.map(l => ({ ...l, id: `${month}:${l.id}`, planId: plan.id, groupId: gid })))
    }
  })
  return plan
}

// Which restart this phone's data belongs to (see RESET_EPOCH in ledger.ts).
export const getEpoch = () => Number(localStorage.getItem('taka-epoch') ?? '0')
export const setEpoch = (n: number) => localStorage.setItem('taka-epoch', String(n))

export async function exportAll(): Promise<Snapshot> {
  const [accounts, origins, plans, incomes, groups, lines, txns] = await Promise.all([
    db.accounts.toArray(), db.origins.toArray(), db.plans.toArray(), db.incomes.toArray(),
    db.groups.toArray(), db.lines.toArray(), db.txns.toArray(),
  ])
  return { app: 'taka', version: 1, epoch: getEpoch(), exportedAt: new Date().toISOString(), accounts, origins, plans, incomes, groups, lines, txns }
}

/** Replace every table with a snapshot, in one transaction (all or nothing). */
export async function writeSnapshot(s: Snapshot) {
  await db.transaction('rw', TABLES.map(t => db.table(t)), async () => {
    for (const t of TABLES) { await db.table(t).clear(); await db.table(t).bulkAdd((s[t] ?? []) as never[]) }
  })
}

/** One-time restart requested in Dec 2026. Keeps a full copy of the old data first. */
export async function restartIfNeeded(): Promise<boolean> {
  if (getEpoch() >= RESET_EPOCH) return false
  const before = await exportAll()
  // A brand-new install has nothing to restart: just mark it as up to date.
  if (!before.txns.length && !before.plans.length && before.accounts.every(a => a.opening === 0)) { setEpoch(RESET_EPOCH); return false }
  try { localStorage.setItem('taka-pre-reset', JSON.stringify(before)) } catch { /* storage full: cloud keeps 10 old versions */ }
  await writeSnapshot(buildRestart(before))
  setEpoch(RESET_EPOCH)
  await ensureSavings()
  return true
}

/**
 * v2.1: the first restart set every budget amount to ৳0. Put back the amounts from the copy kept before
 * that restart, once, and only where the amount is still ৳0 (anything typed since is kept).
 */
export async function restoreBudgetAmounts(): Promise<number> {
  if (localStorage.getItem('taka-budget-restored')) return 0
  let n = 0
  try {
    const raw = localStorage.getItem('taka-pre-reset')
    if (raw) {
      const r = buildRestart(JSON.parse(raw) as Snapshot)
      await db.transaction('rw', [db.lines, db.incomes], async () => {
        for (const l of r.lines) {
          const cur = await db.lines.get(l.id)
          if (cur && cur.amount === 0 && l.amount > 0) { await db.lines.update(l.id, { amount: l.amount }); n++ }
        }
        for (const i of r.incomes) {
          const cur = await db.incomes.get(i.id)
          if (cur && cur.expected === 0 && i.expected > 0) { await db.incomes.update(i.id, { expected: i.expected }); n++ }
        }
      })
    }
  } catch { return 0 } // try again next start
  localStorage.setItem('taka-budget-restored', '1')
  return n
}

export async function importAll(data: Snapshot) {
  if (data?.app !== 'taka') throw new Error('এটা Taka-র ব্যাকআপ ফাইল না')
  await writeSnapshot(data)
  // A file the person loads on purpose is never restarted again, whatever restart it came from.
  setEpoch(Math.max(data.epoch ?? 0, RESET_EPOCH))
  await ensureSavings()
}
