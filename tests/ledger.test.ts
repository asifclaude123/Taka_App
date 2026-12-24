import { describe, expect, it } from 'vitest'
import { addMonths, balanceOf, buildRestart, estProfitPerPeriod, flowsOf, groupTotal, mergeSnapshots, nextInstallmentDate, nextProfitDate, pullDecision, type Snapshot } from '../src/ledger'
import type { Account, Txn } from '../src/db'

const T = (o: Partial<Txn> & Pick<Txn, 'type' | 'amount' | 'accountId'>): Txn => ({ id: Math.random().toString(36), date: '2027-01-10', createdAt: 1, updatedAt: 1, ...o })
const A = (id: string, kind: Account['kind'], opening = 0): Account => ({ id, name: id, kind, opening, order: 0 })

describe('balances', () => {
  const accs = [A('cash', 'cash', 1000), A('bank', 'bank'), A('sav', 'savings'), A('dps', 'investment', 50000)]
  const txns: Txn[] = [
    T({ type: 'income', amount: 30000, accountId: 'bank' }),
    T({ type: 'expense', amount: 400, accountId: 'cash' }),
    T({ type: 'transfer', amount: 10000, accountId: 'bank', toAccountId: 'sav' }),
    T({ type: 'transfer', amount: 5000, accountId: 'sav', toAccountId: 'dps' }),   // installment from savings
    T({ type: 'profit', amount: 700, accountId: 'dps', toAccountId: 'dps' }),      // reinvested
    T({ type: 'profit', amount: 300, accountId: 'dps', toAccountId: 'sav' }),      // paid to savings
    T({ type: 'transfer', amount: 2000, accountId: 'dps', toAccountId: 'bank' }),  // withdrawn
    T({ type: 'expense', amount: 100, accountId: 'sav' }),                         // spent from savings
  ]
  it('each account', () => {
    expect(balanceOf('cash', 1000, txns)).toBe(600)
    expect(balanceOf('bank', 0, txns)).toBe(30000 - 10000 + 2000)
    expect(balanceOf('sav', 0, txns)).toBe(10000 - 5000 + 300 - 100)
    expect(balanceOf('dps', 50000, txns)).toBe(50000 + 5000 + 700 - 2000)
  })
  it('group totals add up and money is conserved', () => {
    const main = groupTotal('main', accs, txns), sav = groupTotal('savings', accs, txns), inv = groupTotal('investment', accs, txns)
    expect(main).toBe(600 + 22000)
    expect(sav).toBe(5200)
    expect(inv).toBe(53700)
    // total = openings + income − expenses + profit (transfers move money, never create it)
    expect(main + sav + inv).toBe(1000 + 50000 + 30000 - 400 - 100 + 700 + 300)
  })
  it('monthly flows', () => {
    expect(flowsOf('sav', txns, '2027-01')).toEqual({ inn: 10300, out: 5100 })
    expect(flowsOf('sav', txns, '2027-02')).toEqual({ inn: 0, out: 0 })
  })
})

describe('restart', () => {
  const snap: Snapshot = {
    app: 'taka', version: 1, epoch: 0, exportedAt: '',
    accounts: [A('cash', 'cash', 900), A('savings-main', 'savings', 500)], origins: [],
    plans: [{ id: 'p11', month: '2026-11', createdAt: 0 }, { id: 'p12', month: '2026-12', createdAt: 0 }],
    incomes: [{ id: 'i1', planId: 'p12', name: 'Ads Marketers', expected: 3500000, order: 0 }, { id: 'old', planId: 'p11', name: 'Old', expected: 1, order: 0 }],
    groups: [{ id: 'g1', planId: 'p12', name: 'Home', order: 0 }],
    lines: [{ id: 'l1', planId: 'p12', groupId: 'g1', name: 'বাজার', amount: 200000, order: 0 }],
    txns: [T({ type: 'income', amount: 5, accountId: 'cash' })],
  }
  const r = buildRestart(snap)
  it('clears money, keeps budget amounts for January 2027', () => {
    expect(r.txns).toEqual([])
    expect(r.accounts.every(a => a.opening === 0)).toBe(true)
    expect(r.plans).toEqual([{ id: 'plan-2027-01', month: '2027-01', createdAt: 0 }])
    expect(r.incomes.map(i => [i.name, i.expected, i.planId])).toEqual([['Ads Marketers', 3500000, 'plan-2027-01']])
    expect(r.groups.map(g => g.name)).toEqual(['Home'])
    expect(r.lines.map(l => [l.name, l.amount, l.groupId])).toEqual([['বাজার', 200000, r.groups[0].id]])
    expect(r.epoch).toBe(1)
  })
  it('is deterministic, so two phones produce identical data', () => {
    expect(buildRestart(snap)).toEqual(r)
  })
  it('works on an empty ledger', () => {
    const e = buildRestart({ ...snap, plans: [], incomes: [], groups: [], lines: [] })
    expect(e.plans.length).toBe(1); expect(e.lines).toEqual([])
  })
})

describe('sync', () => {
  const base: Snapshot = { app: 'taka', version: 1, epoch: 1, exportedAt: '', accounts: [], origins: [], plans: [], incomes: [], groups: [], lines: [], txns: [] }
  it('decides by restart first', () => {
    expect(pullDecision(1, 0, true)).toBe('replace')
    expect(pullDecision(1, 0, false)).toBe('replace')
    expect(pullDecision(0, 1, false)).toBe('keep-local')
    expect(pullDecision(1, 1, true)).toBe('merge')
    expect(pullDecision(1, 1, false)).toBe('replace')
  })
  it('merges two plans for the same month into one', () => {
    const remote = { ...base, plans: [{ id: 'R', month: '2027-02', createdAt: 0 }], groups: [{ id: 'gr', planId: 'R', name: 'Home', order: 0 }] }
    const local = { ...base, plans: [{ id: 'L', month: '2027-02', createdAt: 0 }], groups: [{ id: 'gl', planId: 'L', name: 'Self', order: 1 }] }
    const m = mergeSnapshots(remote, local)
    expect(m.plans).toEqual([{ id: 'R', month: '2027-02', createdAt: 0 }])
    expect(m.groups.map(g => g.planId)).toEqual(['R', 'R'])
  })
  it('newer transaction edit wins', () => {
    const r = { ...base, txns: [T({ id: 'x', type: 'expense', amount: 1, accountId: 'c', updatedAt: 5 })] }
    const l = { ...base, txns: [T({ id: 'x', type: 'expense', amount: 2, accountId: 'c', updatedAt: 3 }), T({ id: 'y', type: 'expense', amount: 9, accountId: 'c' })] }
    const m = mergeSnapshots(r, l)
    expect(m.txns.find(t => t.id === 'x')!.amount).toBe(1)
    expect(m.txns.length).toBe(2)
  })
})

describe('investment dates', () => {
  it('adds months and clamps month ends', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15')
  })
  it('next profit date', () => {
    expect(nextProfitDate({ startDate: '2026-01-31', profitEvery: 'monthly' }, '2026-02-15')).toBe('2026-02-28')
    expect(nextProfitDate({ startDate: '2026-06-10', profitEvery: 'quarterly' }, '2026-12-23')).toBe('2027-03-10')
    expect(nextProfitDate({ startDate: '2026-06-10', profitEvery: 'quarterly', maturityDate: '2027-01-01' }, '2026-12-23')).toBeUndefined()
    expect(nextProfitDate({ startDate: '2026-06-10', profitEvery: 'maturity', maturityDate: '2027-06-10' }, '2026-12-23')).toBe('2027-06-10')
    expect(nextProfitDate({ startDate: '2026-06-10', profitEvery: 'yearly' }, '2027-06-10')).toBe('2027-06-10')
    expect(nextProfitDate({ startDate: '2026-06-10' }, '2026-12-23')).toBeUndefined()
  })
  it('next installment date', () => {
    expect(nextInstallmentDate(31, '2027-02-10')).toBe('2027-02-28')
    expect(nextInstallmentDate(5, '2027-02-10')).toBe('2027-03-05')
    expect(nextInstallmentDate(10, '2027-02-10')).toBe('2027-02-10')
    expect(nextInstallmentDate(31, '2026-12-31')).toBe('2026-12-31')
  })
  it('profit estimate', () => {
    expect(estProfitPerPeriod(10000000, 12, 'monthly')).toBe(100000)      // ৳1,00,000 at 12% → ৳1,000 a month
    expect(estProfitPerPeriod(10000000, 12, 'quarterly')).toBe(300000)
    expect(estProfitPerPeriod(10000000, undefined, 'monthly')).toBe(0)
  })
})

import { budgetPace, daysInMonth, groupOf as gOf, monthTotals, spendByCategory, spendByDay, toCSV } from '../src/ledger'
describe('v2.4 helpers', () => {
  it('days in month', () => { expect(daysInMonth('2027-02')).toBe(28); expect(daysInMonth('2028-02')).toBe(29); expect(daysInMonth('2027-01')).toBe(31) })
  it('pace: per day from today, today included', () => {
    const p = budgetPace(3100000, 1000000, '2027-01', '2027-01-11')!
    expect(p.daysLeft).toBe(21); expect(p.perDay).toBe(100000); expect(p.fast).toBe(false)
    expect(budgetPace(3100000, 2000000, '2027-01', '2027-01-11')!.fast).toBe(true)
    expect(budgetPace(100, 200, '2027-01', '2027-01-31')!.perDay).toBe(0)
    expect(budgetPace(100, 0, '2027-02', '2027-01-31')).toBeNull()
    expect(budgetPace(0, 0, '2027-01', '2027-01-05')).toBeNull()
  })
  it('loan accounts are their own group (not in current balance)', () => expect(gOf({ kind: 'loan' })).toBe('loan'))
  const tx = (o: object) => ({ id: Math.random().toString(), amount: 100, accountId: 'a', createdAt: 0, updatedAt: 0, ...o }) as never
  it('spend by day lists every day', () => {
    const d = spendByDay('2027-02', [tx({ type: 'expense', date: '2027-02-03' }), tx({ type: 'expense', date: '2027-02-03' }), tx({ type: 'income', date: '2027-02-03' }), tx({ type: 'expense', date: '2027-03-01' })])
    expect(d.length).toBe(28); expect(d[2]).toEqual({ date: '2027-02-03', amount: 200 }); expect(d.reduce((s, x) => s + x.amount, 0)).toBe(200)
  })
  it('month totals and categories', () => {
    const ts = [tx({ type: 'expense', date: '2027-01-02', budgetLineId: 'l1' }), tx({ type: 'expense', date: '2027-01-03', amount: 300 }), tx({ type: 'income', date: '2027-01-04', amount: 900 }), tx({ type: 'transfer', date: '2027-01-04', amount: 5000 })]
    expect(monthTotals(['2027-01'], ts)).toEqual([{ month: '2027-01', income: 900, expense: 400 }])
    expect(spendByCategory(ts, id => (id === 'l1' ? 'বাজার' : undefined))).toEqual([{ name: 'Unplanned', amount: 300, count: 1 }, { name: 'বাজার', amount: 100, count: 1 }])
  })
  it('csv quotes commas, quotes and newlines', () => expect(toCSV([['a,b', 'x"y', 'n\nl', 5]])).toBe('"a,b","x""y","n\nl",5'))
})
