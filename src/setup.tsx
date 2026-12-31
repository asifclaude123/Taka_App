import { useState } from 'react'
import { CalendarClock, Check, Sparkles } from 'lucide-react'
import { db, ensurePlan, uid, type Bill } from './db'
import { budgetMonth, fmt } from './lib'
import { haptic } from './haptics'

/*
 * A setup link: the budget (and bills) travel inside the link's # part, which never leaves the phone
 * and is never stored in the app's code. Opening the link shows everything once and asks before
 * writing. Only budget items and income sources are touched; transactions and balances never are.
 */
export interface SetupLine { g: string; n: string; a?: number /* taka */; b?: { e?: 'm' | 'y'; d: number; m?: number; a?: number } }
export interface SetupSpec { l?: SetupLine[]; i?: { n: string; a: number }[] }

export function readSetupLink(text: string = location.hash): SetupSpec | null {
  const m = text.match(/#setup=([A-Za-z0-9_-]+)/)
  if (!m) return null
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))
    const json = new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)))
    const spec = JSON.parse(json) as SetupSpec
    return Array.isArray(spec.l) || Array.isArray(spec.i) ? spec : null
  } catch { return null }
}
export function clearSetupLink() { history.replaceState(history.state, '', location.pathname + location.search) }

const norm = (s: string) => s.trim().toLowerCase()

/** Apply to the budget month and every later month that already exists. Amounts are only filled where ৳0; bill settings are set. */
export async function applySetup(spec: SetupSpec) {
  const first = budgetMonth()
  await ensurePlan(first)
  let changed = 0
  await db.transaction('rw', [db.plans, db.groups, db.lines, db.incomes], async () => {
    const plans = (await db.plans.toArray()).filter(p => p.month >= first)
    for (const plan of plans) {
      const groups = await db.groups.where('planId').equals(plan.id).toArray()
      const lines = await db.lines.where('planId').equals(plan.id).toArray()
      for (const s of spec.l ?? []) {
        let g = groups.find(x => norm(x.name) === norm(s.g))
        if (!g) { g = { id: `${plan.month}:set-${uid()}`, planId: plan.id, name: s.g, order: groups.length }; groups.push(g); await db.groups.add(g) }
        const amount = Math.round((s.a ?? 0) * 100)
        const bill: Bill | undefined = s.b ? { every: s.b.e === 'y' ? 'year' : 'month', day: s.b.d, amount: Math.round((s.b.a ?? s.a ?? 0) * 100), ...(s.b.e === 'y' ? { month: s.b.m ?? 1 } : {}) } : undefined
        const cur = lines.find(x => norm(x.name) === norm(s.n))
        if (!cur) {
          const n = { id: `${plan.month}:set-${uid()}`, planId: plan.id, groupId: g.id, name: s.n, amount, order: lines.filter(x => x.groupId === g!.id).length, ...(bill ? { bill } : {}) }
          lines.push(n); await db.lines.add(n); changed++
        } else {
          const patch: Record<string, unknown> = {}
          if (cur.amount === 0 && amount > 0) patch.amount = amount
          if (bill) patch.bill = bill
          if (Object.keys(patch).length) { await db.lines.update(cur.id, patch); changed++ }
        }
      }
      const incs = await db.incomes.where('planId').equals(plan.id).toArray()
      for (const s of spec.i ?? []) {
        const cur = incs.find(x => norm(x.name) === norm(s.n)), expected = Math.round(s.a * 100)
        if (!cur) { await db.incomes.add({ id: `${plan.month}:set-${uid()}`, planId: plan.id, name: s.n, expected, order: incs.length }); changed++ }
        else if (cur.expected === 0 && expected > 0) { await db.incomes.update(cur.id, { expected }); changed++ }
      }
    }
  })
  return changed
}

/** Shows what the link will set and asks once. */
export function SetupSheet({ spec, onDone, toast }: { spec: SetupSpec; onDone: () => void; toast: (m: string) => void }) {
  const [busy, setBusy] = useState(false)
  const groups = [...new Set((spec.l ?? []).map(l => l.g))]
  const total = (spec.l ?? []).reduce((s, l) => s + (l.a ?? 0), 0)
  const go = async () => {
    setBusy(true)
    try { const n = await applySetup(spec); haptic('success'); toast(n ? 'বাজেট আর বিল বসে গেছে' : 'সব আগে থেকেই বসানো ছিল'); onDone() }
    catch { toast('বসানো যায়নি, আবার চেষ্টা করুন'); setBusy(false) }
  }
  return (
    <>
      <div className="scrim" />
      <div className="sheet tall" role="dialog" aria-label="বাজেট সেটআপ">
        <div className="grab" />
        <div className="sheet-head"><span className="iconbtn big"><Sparkles size={20} /></span><h3 style={{ flex: 1, textAlign: 'center' }}>বাজেট সেটআপ</h3><span style={{ width: 40 }} /></div>
        <div className="sheet-scroll">
          <p className="muted" style={{ fontSize: 13, margin: '0 4px 10px' }}>{budgetMonth()} থেকে এই অঙ্কগুলো বসবে। যে খাতে আপনি আগেই অঙ্ক দিয়েছেন সেটা বদলাবে না। লেনদেন আর ব্যালেন্সে হাত দেওয়া হবে না।</p>
          {groups.map(g => (
            <div key={g}>
              <div className="eyebrow"><span>{g}</span><span className="num">{fmt(Math.round((spec.l ?? []).filter(l => l.g === g).reduce((s, l) => s + (l.a ?? 0), 0) * 100))}</span></div>
              <div className="card list">
                {(spec.l ?? []).filter(l => l.g === g).map(l => (
                  <div key={l.n} className="ltap" style={{ gridTemplateColumns: '1fr auto' }}>
                    <span className="nm">{l.n}{l.b && <span className="billtag"><CalendarClock size={11} />{l.b.e === 'y' ? `${l.b.d}/${l.b.m}` : `প্রতি মাসের ${l.b.d}`}</span>}</span>
                    <span className="num">{l.a ? fmt(Math.round(l.a * 100)) : '—'}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {spec.i?.length ? (<>
            <div className="eyebrow"><span>আয়</span><span className="num">{fmt(Math.round(spec.i.reduce((s, x) => s + x.a, 0) * 100))}</span></div>
            <div className="card list">{spec.i.map(x => <div key={x.n} className="ltap" style={{ gridTemplateColumns: '1fr auto' }}><span className="nm">{x.n}</span><span className="num">{fmt(Math.round(x.a * 100))}</span></div>)}</div>
          </>) : null}
          <div className="eyebrow"><span>মোট খরচের বাজেট</span><span className="num">{fmt(Math.round(total * 100))}</span></div>
          <button className="primary press" disabled={busy} onClick={go}><Check size={17} style={{ verticalAlign: -3, marginRight: 6 }} />হ্যাঁ, বসিয়ে দিন</button>
          <button className="link" style={{ display: 'block', margin: '12px auto 0' }} onClick={onDone} disabled={busy}>এখন না</button>
        </div>
      </div>
    </>
  )
}

/** Read a copied setup link from the clipboard (or ask to paste it). */
export async function setupFromClipboard(): Promise<SetupSpec | null> {
  let text = ''
  try { text = await navigator.clipboard.readText() } catch { /* no permission */ }
  if (!readSetupLink(text)) text = window.prompt('কপি করা সেটআপ লিংকটা এখানে পেস্ট করুন') ?? ''
  return readSetupLink(text)
}
