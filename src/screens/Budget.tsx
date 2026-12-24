import { useEffect, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Copy, Plus, Trash2 } from 'lucide-react'
import { db, ensurePlan, shiftMonth, todayISO, uid, monthOf, type BudgetGroup, type BudgetLine, type IncomeSource } from '../db'
import { fmt, monthLabel, spentByLine, usePlanData } from '../lib'
import { haptic } from '../haptics'
import { BUDGET_START } from '../ledger'
import { askDelete } from '../confirm'
import { PaceBar, paceText } from '../PaceBar'

function TextInput({ value, onCommit, className = 'ed', placeholder }: { value: string; onCommit: (v: string) => void; className?: string; placeholder?: string }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return <input className={className} value={v} placeholder={placeholder} onChange={e => setV(e.target.value)}
    onBlur={() => { const t = v.trim(); if (t && t !== value) onCommit(t); else setV(value) }}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

function MoneyInput({ paisa, onCommit }: { paisa: number; onCommit: (p: number) => void }) {
  const show = (p: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(p / 100)
  const [v, setV] = useState(show(paisa))
  const [focus, setFocus] = useState(false)
  useEffect(() => { if (!focus) setV(show(paisa)) }, [paisa, focus])
  return <input className="ed money" inputMode="decimal" value={focus ? v : '৳' + v}
    onFocus={() => { setFocus(true); setV(String(paisa / 100)) }}
    onChange={e => setV(e.target.value.replace(/[^0-9.]/g, ''))}
    onBlur={() => { setFocus(false); const p = Math.round((parseFloat(v) || 0) * 100); if (p !== paisa) onCommit(p); setV(show(p)) }}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

export default function Budget({ month, setMonth, toast }: { month: string; setMonth: (m: string) => void; toast: (m: string, undo?: () => void) => void }) {
  const pd = usePlanData(month)
  const plan = pd?.plan
  const incomes = pd?.incomes ?? []
  const groups = pd?.groups ?? []
  const lines = pd?.lines ?? []
  const mt = pd?.monthTxns ?? []
  const sbl = spentByLine(mt)
  const lineIds = new Set(lines.map(l => l.id))
  const unplanned = mt.filter(t => t.type === 'expense' && !lineIds.has(t.budgetLineId ?? '')).reduce((s, t) => s + t.amount, 0)

  const expected = incomes.reduce((s, i) => s + i.expected, 0)
  const allocated = lines.reduce((s, l) => s + l.amount, 0)
  const spent = mt.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const received = mt.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const overspend = lines.reduce((s, l) => s + Math.max(0, (sbl.get(l.id) ?? 0) - l.amount), 0)

  const receivedFor = (id: string) => mt.filter(t => t.type === 'income' && t.incomeSourceId === id).reduce((s, t) => s + t.amount, 0)

  const markReceived = async (src: IncomeSource) => {
    const got = receivedFor(src.id)
    const due = src.expected - got
    if (due <= 0) return toast(`${src.name}: পুরো টাকা পাওয়া হয়ে গেছে`)
    const acc = (await db.accounts.orderBy('order').filter(a => !a.archived && a.kind !== 'savings' && a.kind !== 'investment' && a.kind !== 'loan').first())
    if (!acc) return
    const today = todayISO()
    const id = uid()
    haptic('success')
    await db.txns.add({ id, type: 'income', amount: due, accountId: acc.id, incomeSourceId: src.id, date: monthOf(today) === month ? today : `${month}-01`, createdAt: Date.now(), updatedAt: Date.now() })
    toast(`${src.name} ${fmt(due)} ${acc.name}-এ যোগ হলো`, () => db.txns.delete(id))
  }

  const delLine = async (l: BudgetLine) => { if (!(await askDelete(`"${l.name}" আইটেমটা বাজেট থেকে বাদ যাবে।`))) return; await db.lines.delete(l.id); toast(`"${l.name}" বাদ দেওয়া হলো`, () => db.lines.put(l)) }
  const delIncome = async (i: IncomeSource) => { if (!(await askDelete(`"${i.name}" আয়ের উৎসটা বাদ যাবে।`))) return; await db.incomes.delete(i.id); toast(`"${i.name}" বাদ দেওয়া হলো`, () => db.incomes.put(i)) }
  const delGroup = async (g: BudgetGroup) => {
    if (!(await askDelete(`"${g.name}" গ্রুপ আর এর সব আইটেম বাদ যাবে।`))) return
    const ls = lines.filter(l => l.groupId === g.id)
    await db.transaction('rw', db.groups, db.lines, async () => { await db.groups.delete(g.id); await db.lines.bulkDelete(ls.map(l => l.id)) })
    toast(`"${g.name}" গ্রুপ বাদ দেওয়া হলো`, async () => { await db.groups.put(g); await db.lines.bulkPut(ls) })
  }
  const addLine = (g: BudgetGroup) => db.lines.add({ id: uid(), planId: plan!.id, groupId: g.id, name: 'নতুন আইটেম', amount: 0, order: lines.filter(l => l.groupId === g.id).length })
  const addGroup = () => db.groups.add({ id: uid(), planId: plan!.id, name: 'নতুন গ্রুপ', order: groups.length })
  const addIncome = () => db.incomes.add({ id: uid(), planId: plan!.id, name: 'নতুন আয়', expected: 0, order: incomes.length })

  const copyNext = async () => {
    const next = shiftMonth(month, 1)
    const exists = await db.plans.where('month').equals(next).first()
    if (exists) { setMonth(next); return toast(`${monthLabel(next)}-এর প্ল্যান আগেই আছে`) }
    await ensurePlan(next)
    setMonth(next)
    toast(`${monthLabel(next)}-এ কপি হলো`)
  }

  return (
    <div className="screen">
      <div className="top"><h1 className="title">বাজেট</h1></div>
      <div className="monthbar">
        <button className="iconbtn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="আগের মাস"><ChevronLeft size={20} /></button>
        <b>{monthLabel(month)}</b>
        <button className="iconbtn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="পরের মাস"><ChevronRight size={20} /></button>
      </div>

      {pd && !plan && month < BUDGET_START && (
        <div className="card empty">বাজেট শুরু হবে {monthLabel(BUDGET_START)} থেকে।
          <button className="primary press" onClick={() => setMonth(BUDGET_START)}>{monthLabel(BUDGET_START)}-এর বাজেট দেখুন</button>
        </div>
      )}
      {pd && !plan && month >= BUDGET_START && (
        <div className="card empty">
          এই মাসের প্ল্যান নেই।
          <button className="primary" onClick={() => ensurePlan(month)}>আগের মাস থেকে কপি করে তৈরি করুন</button>
        </div>
      )}

      {plan && (<>
        <div className="stat3">
          <div><span>প্ল্যান আয়</span><b>{fmt(expected)}</b></div>
          <div><span>বরাদ্দ</span><b>{fmt(allocated)}</b></div>
          <div><span>বরাদ্দের বাইরে</span><b style={{ color: expected - allocated < 0 ? 'var(--expense)' : 'var(--green)' }}>{fmt(expected - allocated)}</b></div>
        </div>
        <div className="stat3" style={{ marginTop: 10 }}>
          <div><span>আয় পেয়েছি</span><b style={{ color: 'var(--green)' }}>{fmt(received)}</b></div>
          <div><span>খরচ হয়েছে</span><b>{fmt(spent)}</b></div>
          <div><span>বাড়তি খরচ</span><b style={{ color: overspend + unplanned ? 'var(--expense)' : undefined }}>{fmt(overspend + unplanned)}</b></div>
        </div>

        <div className="eyebrow"><span>আয়</span><span className="num">{fmt(expected)}</span></div>
        <div className="card list">
          {incomes.map(i => {
            const got = receivedFor(i.id)
            const done = got >= i.expected && i.expected > 0
            return (
              <div key={i.id}>
                <div className="lrow" style={{ gridTemplateColumns: '24px 1fr auto 28px' }}>
                  <button className={'check' + (done ? ' on' : '')} onClick={() => markReceived(i)} aria-label="পেয়েছি">{done && <Check size={15} />}</button>
                  <TextInput value={i.name} onCommit={name => db.incomes.update(i.id, { name })} />
                  <MoneyInput paisa={i.expected} onCommit={expected => db.incomes.update(i.id, { expected })} />
                  <button className="iconbtn" onClick={() => delIncome(i)} aria-label="বাদ দিন"><Trash2 size={15} /></button>
                  {got > 0 && !done && <div className="meta" style={{ gridColumn: '2 / 4' }}>পেয়েছি {fmt(got)}, বাকি {fmt(i.expected - got)}</div>}
                </div>
              </div>
            )
          })}
          <button className="addrow" onClick={addIncome}><Plus size={16} /> আয়ের উৎস যোগ করুন</button>
        </div>

        {groups.map(g => {
          const ls = lines.filter(l => l.groupId === g.id)
          const alloc = ls.reduce((s, l) => s + l.amount, 0)
          const used = ls.reduce((s, l) => s + (sbl.get(l.id) ?? 0), 0)
          const left = alloc - used
          return (
            <div key={g.id} className="card gcard">
              <div className="ghead">
                <div className="r1">
                  <TextInput className="ed gname" value={g.name} onCommit={name => db.groups.update(g.id, { name })} />
                  <span className="amt num">{fmt(alloc)}</span>
                  <button className="iconbtn" onClick={() => delGroup(g)} aria-label="গ্রুপ বাদ দিন"><Trash2 size={15} /></button>
                </div>
                <div className="r2"><span>খরচ {fmt(used)}</span><span style={{ color: left < 0 ? 'var(--expense)' : 'var(--green)', fontWeight: 700 }}>{left < 0 ? `${fmt(-left)} বেশি` : `${fmt(left)} বাকি`}</span></div>
                <PaceBar alloc={alloc} used={used} month={month} />
                {paceText(alloc, used, month) && <div className="pacetxt">{paceText(alloc, used, month)}</div>}
              </div>
              <div className="list" style={{ borderTop: '1px solid var(--line)' }}>
                {ls.map(l => {
                  const u = sbl.get(l.id) ?? 0
                  const lf = l.amount - u
                  return (
                    <div key={l.id} className="lrow">
                      <TextInput value={l.name} onCommit={name => db.lines.update(l.id, { name })} />
                      <MoneyInput paisa={l.amount} onCommit={amount => db.lines.update(l.id, { amount })} />
                      <button className="iconbtn" onClick={() => delLine(l)} aria-label="বাদ দিন"><Trash2 size={15} /></button>
                      {u > 0 && <div className="meta">খরচ {fmt(u)} · <span style={{ color: lf < 0 ? 'var(--expense)' : 'var(--green)', fontWeight: 600 }}>{lf < 0 ? `${fmt(-lf)} বেশি` : `${fmt(lf)} বাকি`}</span></div>}
                    </div>
                  )
                })}
                <button className="addrow" onClick={() => addLine(g)}><Plus size={16} /> আইটেম যোগ করুন</button>
              </div>
            </div>
          )
        })}
        <button className="card addrow" style={{ marginTop: 12, justifyContent: 'center' }} onClick={addGroup}><Plus size={16} /> নতুন গ্রুপ</button>
        <button className="primary" style={{ background: 'transparent', color: 'var(--ink)', border: '1px solid var(--line)' }} onClick={copyNext}><Copy size={17} style={{ verticalAlign: -3, marginRight: 6 }} />পরের মাসে কপি করুন</button>
        <p className="foot">যেকোনো নাম বা টাকায় ট্যাপ করে বদলান। মোট আর সেভিংস নিজে হিসাব হয়।</p>
      </>)}
    </div>
  )
}
