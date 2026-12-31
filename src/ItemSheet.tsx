import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, Trash2, X } from 'lucide-react'
import { db, uid, type Bill, type BudgetLine, type IncomeSource } from './db'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'
import { askDelete } from './confirm'
import { fmt } from './lib'

/** Add or edit one budget item (with its bill settings) or one income source, with a clear Save. */
export type ItemSpec =
  | { kind: 'line'; planId: string; groupId: string; line?: BudgetLine; asBill?: boolean }
  | { kind: 'income'; planId: string; income?: IncomeSource }

const MONTHS = ['জানু', 'ফেব্রু', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টে', 'অক্টো', 'নভে', 'ডিসে']
const toTaka = (p?: number) => (p ? String(p / 100) : '')
const toPaisa = (v: string) => Math.round((parseFloat(v) || 0) * 100)

export default function ItemSheet({ spec, onClose, toast }: { spec: ItemSpec; onClose: () => void; toast: (m: string, undo?: () => void) => void }) {
  const drag = useDragClose(onClose)
  const groups = useLiveQuery(() => db.groups.where('planId').equals(spec.planId).sortBy('order'), [spec.planId]) ?? []
  const isLine = spec.kind === 'line'
  const editing = isLine ? spec.line : spec.income
  const [name, setName] = useState(editing?.name ?? '')
  const [amount, setAmount] = useState(toTaka(isLine ? spec.line?.amount : spec.income?.expected))
  const [groupId, setGroupId] = useState(isLine ? spec.line?.groupId ?? spec.groupId : '')
  const b0 = isLine ? spec.line?.bill : undefined
  const [isBill, setIsBill] = useState(!!b0 || (spec.kind === 'line' && !!spec.asBill))
  const [every, setEvery] = useState<Bill['every']>(b0?.every ?? 'month')
  const [day, setDay] = useState(b0?.day ?? 5)
  const [month, setMonth] = useState(b0?.month ?? new Date().getMonth() + 1)
  const [billAmount, setBillAmount] = useState(toTaka(b0?.amount))
  const [busy, setBusy] = useState(false)

  const paisa = toPaisa(amount)
  const billPaisa = toPaisa(billAmount) || paisa
  const ok = name.trim().length > 0 && (!isBill || billPaisa > 0)

  const save = async () => {
    if (!ok || busy) return
    setBusy(true)
    try {
      const n = name.trim()
      if (spec.kind === 'income') {
        if (spec.income) await db.incomes.update(spec.income.id, { name: n, expected: paisa })
        else await db.incomes.add({ id: uid(), planId: spec.planId, name: n, expected: paisa, order: await db.incomes.where('planId').equals(spec.planId).count() })
      } else {
        const bill: Bill | undefined = isBill ? { every, day, amount: billPaisa, ...(every === 'year' ? { month } : {}) } : undefined
        if (spec.line) {
          // Dexie keeps fields that aren't mentioned, so remove the bill explicitly when it is turned off
          await db.lines.update(spec.line.id, { name: n, amount: paisa, groupId, bill } as Partial<BudgetLine>)
        } else {
          await db.lines.add({ id: uid(), planId: spec.planId, groupId, name: n, amount: paisa, order: await db.lines.where('groupId').equals(groupId).count(), ...(bill ? { bill } : {}) })
        }
      }
      haptic('success')
      toast(editing ? 'সেভ হলো' : `${n} যোগ হলো`)
      onClose()
    } finally { setBusy(false) }
  }

  const remove = async () => {
    if (!editing) return
    const used = spec.kind === 'line' ? await db.txns.where('budgetLineId').equals(editing.id).count() : await db.txns.filter(t => t.incomeSourceId === editing.id).count()
    if (!(await askDelete(used ? `"${editing.name}" মুছবে। এর ${used}টা লেনদেন থাকবে, তবে খাত ছাড়া ("Unplanned") দেখাবে।` : `"${editing.name}" মুছে যাবে।`))) return
    if (spec.kind === 'line') { const l = spec.line!; await db.lines.delete(l.id); toast(`${l.name} মুছে গেছে`, () => db.lines.put(l)) }
    else { const i = spec.income!; await db.incomes.delete(i.id); toast(`${i.name} মুছে গেছে`, () => db.incomes.put(i)) }
    onClose()
  }

  const dueText = every === 'month' ? `প্রতি মাসের ${day} তারিখ` : `প্রতি বছর ${day} ${MONTHS[month - 1]}`

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet tall" {...drag} role="dialog" aria-label={isLine ? 'বাজেট আইটেম' : 'আয়ের উৎস'}>
        <div className="grab" />
        <div className="sheet-head">
          <span style={{ width: 40 }} />
          <h3 style={{ flex: 1, textAlign: 'center' }}>{editing ? (isLine ? 'আইটেম এডিট' : 'আয়ের উৎস এডিট') : isLine ? (spec.kind === 'line' && spec.asBill ? 'নতুন বিল / সাবস্ক্রিপশন' : 'নতুন বাজেট আইটেম') : 'নতুন আয়ের উৎস'}</h3>
          <button className="iconbtn big press" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll form itemform">
          <label className="flabel">নাম</label>
          <input className="finput" autoFocus={!editing} value={name} onChange={e => setName(e.target.value)} placeholder={isLine ? (spec.kind === 'line' && spec.asBill ? 'যেমন: Netflix, Canva' : 'যেমন: Google Drive, বাজার') : 'যেমন: Ads Marketers'} />

          <label className="flabel">{isLine ? 'মাসিক বাজেট' : 'এ মাসে আশা করছি'}</label>
          <div className="moneyfield"><span>৳</span><input inputMode="decimal" value={amount} placeholder="0" onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} /></div>

          {isLine && groups.length > 1 && (<>
            <label className="flabel">গ্রুপ</label>
            <div className="chips">{groups.map(g => <button key={g.id} className={'chip' + (groupId === g.id ? ' on' : '')} onClick={() => { haptic('tick'); setGroupId(g.id) }}>{g.name}</button>)}</div>
          </>)}

          {isLine && (
            <div className={'billbox' + (isBill ? ' on' : '')}>
              <button className="billtoggle" onClick={() => { haptic('tick'); setIsBill(v => !v) }} aria-pressed={isBill}>
                <span className="bi"><CalendarClock size={18} /></span>
                <span className="bt"><b>এটা একটা বিল</b><small>{isBill ? dueText : 'নির্দিষ্ট দিনে দিতে হয় (WiFi, Claude…)'}</small></span>
                <span className={'switch' + (isBill ? ' on' : '')}><i /></span>
              </button>
              {isBill && (
                <div className="billfields">
                  <div className="seg">
                    <button className={every === 'month' ? 'on' : ''} onClick={() => { haptic('tick'); setEvery('month') }}>প্রতি মাসে</button>
                    <button className={every === 'year' ? 'on' : ''} onClick={() => { haptic('tick'); setEvery('year') }}>প্রতি বছরে</button>
                  </div>
                  {every === 'year' && (<>
                    <label className="flabel">কোন মাসে</label>
                    <div className="mgrid">{MONTHS.map((m, i) => <button key={m} className={'chip' + (month === i + 1 ? ' on' : '')} onClick={() => { haptic('tick'); setMonth(i + 1) }}>{m}</button>)}</div>
                  </>)}
                  <label className="flabel">শেষ দিন (তারিখ)</label>
                  <div className="daygrid">{Array.from({ length: 31 }, (_, i) => i + 1).map(d => <button key={d} className={'dd' + (day === d ? ' on' : '')} onClick={() => { haptic('tick'); setDay(d) }}>{d}</button>)}</div>
                  <label className="flabel">বিলের টাকা</label>
                  <div className="moneyfield small"><span>৳</span><input inputMode="decimal" value={billAmount} placeholder={amount || '0'} onChange={e => setBillAmount(e.target.value.replace(/[^0-9.]/g, ''))} /></div>
                  <p className="muted" style={{ fontSize: 12, margin: '6px 2px 0' }}>শেষ দিনের আগের দিন মনে করিয়ে দেওয়া হবে। খালি রাখলে বাজেটের অঙ্কই ({fmt(paisa)}) ধরা হবে।</p>
                </div>
              )}
            </div>
          )}

          <button className="primary press" disabled={!ok || busy} onClick={save}>{editing ? 'সেভ করুন' : 'যোগ করুন'}</button>
          {editing && <button className="link danger" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '14px auto 0' }} onClick={remove}><Trash2 size={15} />মুছে দিন</button>}
        </div>
      </div>
    </>
  )
}
