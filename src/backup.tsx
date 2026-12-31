import { useRef, type ReactNode } from 'react'
import { db, ensurePlan, exportAll, importAll, todayISO, uid } from './db'
import { budgetMonth } from './lib'
import { ask } from './confirm'
import { haptic } from './haptics'
import { toCSV } from './ledger'

const TYPE_BN: Record<string, string> = { expense: 'খরচ', income: 'আয়', transfer: 'ট্রান্সফার', profit: 'প্রফিট' }

/** Every transaction as a CSV file that opens in Excel or Google Sheets (Bangla kept with a BOM). */
export async function doExportCSV() {
  const [txns, accounts, lines, incomes] = await Promise.all([db.txns.toArray(), db.accounts.toArray(), db.lines.toArray(), db.incomes.toArray()])
  const acc = new Map(accounts.map(a => [a.id, a.name]))
  const line = new Map(lines.map(l => [l.id, l.name]))
  const inc = new Map(incomes.map(i => [i.id, i.name]))
  const rows: (string | number | undefined)[][] = [['Date', 'Type', 'Amount (BDT)', 'Category', 'From', 'To', 'Note']]
  for (const t of [...txns].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)) {
    const cat = t.type === 'expense' ? (line.get(t.budgetLineId ?? '') ?? 'Unplanned') : t.type === 'income' ? (inc.get(t.incomeSourceId ?? '') ?? 'অন্যান্য') : ''
    const into = t.type === 'transfer' || t.type === 'profit'
    rows.push([t.date, TYPE_BN[t.type] ?? t.type, (t.amount / 100).toFixed(2), cat, t.type === 'income' ? '' : acc.get(t.accountId), t.type === 'income' ? acc.get(t.accountId) : into ? acc.get(t.toAccountId ?? '') : '', t.note])
  }
  const blob = new Blob(['\ufeff' + toCSV(rows)], { type: 'text/csv;charset=utf-8' })
  const name = `taka-transactions-${todayISO()}.csv`
  const f = new File([blob], name, { type: 'text/csv' })
  if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: name }); return } catch { /* fall back */ } }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export async function doExport() {
  const data = await exportAll()
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
  const name = `taka-backup-${todayISO()}.json`
  localStorage.setItem('taka-last-backup', todayISO())
  const f = new File([blob], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], title: name }); return } catch { /* fall back to download */ }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export function daysSinceBackup() {
  const d = localStorage.getItem('taka-last-backup')
  if (!d) return Infinity
  return Math.floor((Date.parse(todayISO()) - Date.parse(d)) / 864e5)
}

/** Opens the phone's file manager and loads a Taka JSON file. */
export function ImportButton({ className, children, toast, onDone }: { className?: string; children: ReactNode; toast: (m: string) => void; onDone?: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const load = async (f: File) => {
    try {
      const data = JSON.parse(await f.text())
      const hasData = (await db.txns.count()) > 0 || (await db.groups.count()) > 0
      if (hasData && !(await ask({ title: 'ফাইলের ডেটা আনবেন?', body: 'অ্যাপের বর্তমান সব ডেটা এই ফাইলের ডেটা দিয়ে বদলে যাবে।', yes: 'হ্যাঁ, আনুন', no: 'না', danger: true }))) return
      await importAll(data)
      await ensurePlan(budgetMonth()) // the budget being followed always has a plan
      localStorage.setItem('taka-last-backup', todayISO())
      toast('ফাইল থেকে সব ডেটা লোড হলো')
      onDone?.()
    } catch (e) {
      toast(e instanceof SyntaxError ? 'ফাইলটা পড়া যায়নি, এটা JSON ফাইল না' : e instanceof Error ? e.message : 'ফাইলটা পড়া যায়নি')
    }
  }
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()}>{children}</button>
      {/* No accept filter: Android file managers often hide .json files when a type filter is set */}
      <input ref={ref} type="file" hidden onChange={e => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = '' }} />
    </>
  )
}

/**
 * Fill in budget amounts from a Taka file (e.g. the notebook plan) without touching anything else:
 * items are matched by group + name in the budget month and every later month that exists; only
 * amounts that are still ৳0 are filled. Items or income sources the app doesn't have yet are added.
 * Transactions, accounts and balances in the file are ignored.
 */
export async function importBudgetAmounts(data: unknown) {
  const d = data as { plans?: { id: string; month: string }[]; groups?: { id: string; planId: string; name: string }[]; lines?: { planId: string; groupId: string; name: string; amount: number }[]; incomes?: { planId: string; name: string; expected: number }[] }
  if (!d?.plans?.length || !d.lines) throw new Error('এই ফাইলে বাজেট প্ল্যান নেই')
  const src = [...d.plans].sort((a, b) => b.month.localeCompare(a.month))[0]
  const norm = (x: string) => x.trim().toLowerCase()
  const sg = new Map((d.groups ?? []).filter(g => g.planId === src.id).map(g => [g.id, g.name]))
  const sLines = d.lines.filter(l => l.planId === src.id && l.amount > 0)
  const sInc = (d.incomes ?? []).filter(i => i.planId === src.id && i.expected > 0)
  const first = budgetMonth()
  await ensurePlan(first)
  let filled = 0, added = 0
  await db.transaction('rw', [db.plans, db.groups, db.lines, db.incomes], async () => {
    const plans = (await db.plans.toArray()).filter(p => p.month >= first)
    for (const plan of plans) {
      const groups = await db.groups.where('planId').equals(plan.id).toArray()
      const lines = await db.lines.where('planId').equals(plan.id).toArray()
      for (const l of sLines) {
        const gname = norm(sg.get(l.groupId) ?? '')
        let g = groups.find(x => norm(x.name) === gname)
        if (!g) { g = { id: `${plan.month}:imp-${uid()}`, planId: plan.id, name: sg.get(l.groupId) ?? 'অন্যান্য', order: groups.length }; groups.push(g); await db.groups.add(g) }
        const cur = lines.find(x => x.groupId === g!.id && norm(x.name) === norm(l.name))
        if (!cur) { const n = { id: `${plan.month}:imp-${uid()}`, planId: plan.id, groupId: g.id, name: l.name, amount: l.amount, order: lines.length }; lines.push(n); await db.lines.add(n); added++ }
        else if (cur.amount === 0) { await db.lines.update(cur.id, { amount: l.amount }); filled++ }
      }
      const incs = await db.incomes.where('planId').equals(plan.id).toArray()
      for (const i of sInc) {
        const cur = incs.find(x => norm(x.name) === norm(i.name))
        if (!cur) { await db.incomes.add({ id: `${plan.month}:imp-${uid()}`, planId: plan.id, name: i.name, expected: i.expected, order: incs.length }); added++ }
        else if (cur.expected === 0) { await db.incomes.update(cur.id, { expected: i.expected }); filled++ }
      }
    }
  })
  return { filled, added }
}

/** Opens the file manager and fills budget amounts only (see importBudgetAmounts). */
export function BudgetAmountsButton({ className, children, toast }: { className?: string; children: ReactNode; toast: (m: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const load = async (f: File) => {
    try {
      const r = await importBudgetAmounts(JSON.parse(await f.text()))
      haptic('success')
      toast(r.filled || r.added ? `বাজেটে ${r.filled}টা অঙ্ক বসলো${r.added ? `, ${r.added}টা নতুন খাত যোগ হলো` : ''}` : 'নতুন কিছু বসানোর ছিল না, সব খাতে আগেই অঙ্ক আছে')
    } catch (e) { toast(e instanceof SyntaxError ? 'ফাইলটা পড়া যায়নি, এটা JSON ফাইল না' : e instanceof Error ? e.message : 'ফাইলটা পড়া যায়নি') }
  }
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()}>{children}</button>
      <input ref={ref} type="file" hidden onChange={e => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = '' }} />
    </>
  )
}
