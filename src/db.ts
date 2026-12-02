import Dexie, { type Table } from 'dexie'

export type TxnType = 'expense' | 'income' | 'transfer'

export interface Account { id: string; name: string; kind: 'cash' | 'mobile' | 'bank' | 'card' | 'savings'; opening: number; order: number; archived?: boolean }
export interface Origin { id: string; name: string; order: number }
export interface MonthPlan { id: string; month: string; createdAt: number }
export interface IncomeSource { id: string; planId: string; name: string; expected: number; order: number }
export interface BudgetGroup { id: string; planId: string; name: string; order: number }
export interface BudgetLine { id: string; planId: string; groupId: string; name: string; amount: number; order: number }
export interface Txn {
  id: string
  type: TxnType
  amount: number // paisa
  accountId: string
  toAccountId?: string
  budgetLineId?: string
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
export async function ensurePlan(month: string): Promise<MonthPlan> {
  const existing = await db.plans.where('month').equals(month).first()
  if (existing) return existing
  const earlier = (await db.plans.toArray()).filter(p => p.month < month).sort((a, b) => b.month.localeCompare(a.month))[0]
  const plan: MonthPlan = { id: uid(), month, createdAt: Date.now() }
  await db.transaction('rw', [db.plans, db.incomes, db.groups, db.lines], async () => {
    await db.plans.add(plan)
    if (!earlier) return
    const incs = await db.incomes.where('planId').equals(earlier.id).toArray()
    await db.incomes.bulkAdd(incs.map(i => ({ ...i, id: uid(), planId: plan.id })))
    const gs = await db.groups.where('planId').equals(earlier.id).toArray()
    for (const g of gs) {
      const gid = uid()
      await db.groups.add({ ...g, id: gid, planId: plan.id })
      const ls = await db.lines.where('groupId').equals(g.id).toArray()
      await db.lines.bulkAdd(ls.map(l => ({ ...l, id: uid(), planId: plan.id, groupId: gid })))
    }
  })
  return plan
}

export async function exportAll() {
  const [accounts, origins, plans, incomes, groups, lines, txns] = await Promise.all([
    db.accounts.toArray(), db.origins.toArray(), db.plans.toArray(), db.incomes.toArray(),
    db.groups.toArray(), db.lines.toArray(), db.txns.toArray(),
  ])
  return { app: 'taka', version: 1, exportedAt: new Date().toISOString(), accounts, origins, plans, incomes, groups, lines, txns }
}

export async function importAll(data: Awaited<ReturnType<typeof exportAll>>) {
  if (data?.app !== 'taka') throw new Error('এটা Taka-র ব্যাকআপ ফাইল না')
  await db.transaction('rw', [db.accounts, db.origins, db.plans, db.incomes, db.groups, db.lines, db.txns], async () => {
    await Promise.all([db.accounts.clear(), db.origins.clear(), db.plans.clear(), db.incomes.clear(), db.groups.clear(), db.lines.clear(), db.txns.clear()])
    await db.accounts.bulkAdd(data.accounts); await db.origins.bulkAdd(data.origins); await db.plans.bulkAdd(data.plans)
    await db.incomes.bulkAdd(data.incomes); await db.groups.bulkAdd(data.groups); await db.lines.bulkAdd(data.lines); await db.txns.bulkAdd(data.txns)
  })
  await ensureSavings()
}
