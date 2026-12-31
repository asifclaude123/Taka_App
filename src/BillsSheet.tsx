import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, Check, Plus, X } from 'lucide-react'
import { db, ensurePlan, todayISO } from './db'
import { groupOf, type DueBill } from './ledger'
import { budgetMonth, fmt } from './lib'
import { AccIcon } from './AccIcon'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'
import { payBill } from './bills'

export const dueLabel = (b: DueBill) => b.daysLeft < 0 ? `${-b.daysLeft} দিন পেরিয়ে গেছে` : b.daysLeft === 0 ? 'আজ শেষ দিন' : b.daysLeft === 1 ? 'আগামীকাল' : `${b.daysLeft} দিন বাকি`
const dateLabel = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** All bills, soonest first, each with a pay button. */
export function BillsSheet({ bills, onClose, onPay, onAdd }: { bills: DueBill[]; onClose: () => void; onPay: (b: DueBill) => void; onAdd: (planId: string, groupId: string) => void }) {
  const drag = useDragClose(onClose)
  const bm = budgetMonth()
  useEffect(() => { void ensurePlan(bm) }, [bm])
  const target = useLiveQuery(async () => {
    const plan = await db.plans.where('month').equals(bm).first()
    if (!plan) return null
    const groups = await db.groups.where('planId').equals(plan.id).sortBy('order')
    const g = groups.find(x => /self|নিজ/i.test(x.name)) ?? groups[0]
    return g ? { planId: plan.id, groupId: g.id } : null
  }, [bm])
  const soon = bills.filter(b => b.daysLeft <= 7).reduce((s, b) => s + b.amount, 0)
  const month = bills.filter(b => b.daysLeft <= 30).reduce((s, b) => s + b.amount, 0)
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet tall" {...drag} role="dialog" aria-label="বিল">
        <div className="grab" />
        <div className="sheet-head">
          <span className="iconbtn big"><CalendarClock size={20} /></span>
          <h3 style={{ flex: 1, textAlign: 'center' }}>বিল</h3>
          <button className="iconbtn big press" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll">
          <div className="loantiles">
            <div className="lt out"><span>৭ দিনের মধ্যে</span><b>{fmt(soon)}</b></div>
            <div className="lt"><span>৩০ দিনের মধ্যে</span><b>{fmt(month)}</b></div>
          </div>
          <div className="card list">
            {bills.map((b, i) => (
              <div key={b.key} className="billrow" style={{ animationDelay: i * 35 + 'ms' }}>
                <div className={'bdate' + (b.daysLeft <= 1 ? ' hot' : '')}><b>{new Date(b.due + 'T00:00:00').getDate()}</b><span>{dateLabel(b.due).split(' ')[1]}</span></div>
                <div className="grow"><div className="t1">{b.name}</div><div className={'t2' + (b.daysLeft <= 1 ? ' hot' : '')}>{dueLabel(b)} · {b.every === 'month' ? 'মাসিক' : 'বাৎসরিক'}</div></div>
                <div className="bamt num">{fmt(b.amount)}</div>
                <button className="paybtn press" onClick={() => { haptic('tap'); onPay(b) }}>দিন</button>
              </div>
            ))}
            {!bills.length && <div className="empty">এখনো কোনো বিল নেই। বাজেটের যেকোনো আইটেমে ট্যাপ করে "এটা একটা বিল" চালু করুন।</div>}
          </div>
          <button className="primary press" style={{ marginTop: 12 }} disabled={!target} onClick={() => { if (target) { haptic('tap'); onAdd(target.planId, target.groupId) } }}><Plus size={17} style={{ verticalAlign: -3, marginRight: 6 }} />নতুন বিল / সাবস্ক্রিপশন</button>
          <p className="foot">নাম, টাকা, তারিখ দিন। বিলটা বাজেটের একটা খাত হিসেবেও থাকবে, তাই দেওয়া টাকা বাজেট থেকে কাটবে।</p>
        </div>
      </div>
    </>
  )
}

/** Pay one bill: amount, from which account, date. */
export function PaySheet({ bill, onClose, toast }: { bill: DueBill; onClose: () => void; toast: (m: string, undo?: () => void) => void }) {
  const drag = useDragClose(onClose)
  const accounts = (useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []).filter(a => !a.archived && (groupOf(a) === 'main' || groupOf(a) === 'savings'))
  const [amount, setAmount] = useState(String(bill.amount / 100))
  const [acc, setAcc] = useState<string>()
  const [date, setDate] = useState(todayISO())
  const [busy, setBusy] = useState(false)
  const accId = acc ?? accounts[0]?.id
  const paisa = Math.round((parseFloat(amount) || 0) * 100)
  const save = async () => {
    if (!accId || paisa <= 0 || busy) return
    setBusy(true)
    try {
      const id = await payBill(bill, { amount: paisa, accountId: accId, date, note: `${bill.name} বিল` })
      haptic('success'); toast(`${bill.name} ${fmt(paisa)} দেওয়া হলো`, () => db.txns.delete(id)); onClose()
    } finally { setBusy(false) }
  }
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" {...drag} role="dialog" aria-label={`${bill.name} বিল দিন`}>
        <div className="grab" />
        <div className="sheet-head">
          <span style={{ width: 40 }} />
          <h3 style={{ flex: 1, textAlign: 'center' }}>{bill.name}</h3>
          <button className="iconbtn big press" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="form" style={{ padding: '0 16px 16px' }}>
          <div className="muted" style={{ textAlign: 'center', fontSize: 13 }}>শেষ দিন {dateLabel(bill.due)} · {dueLabel(bill)}</div>
          <input className="bigamount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} aria-label="টাকা" />
          <div className="glabel">কোথা থেকে দিলেন</div>
          <div className="accgrid">{accounts.map(a => <button key={a.id} className={'acc press' + (accId === a.id ? ' on' : '')} onClick={() => { haptic('tick'); setAcc(a.id) }}><AccIcon kind={a.kind} size={16} /><span>{a.name}</span></button>)}</div>
          <div className="card list" style={{ marginTop: 12 }}><div className="field"><label>তারিখ</label><input type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value || todayISO())} /></div></div>
          <button className="primary press" disabled={busy || paisa <= 0 || !accId} onClick={save}><Check size={17} style={{ verticalAlign: -3, marginRight: 6 }} />পরিশোধ হলো</button>
        </div>
      </div>
    </>
  )
}

/** Auto-scrolling ribbon of upcoming bills on Home. */
export function BillRibbon({ bills, onPay, onAll, hidden }: { bills: DueBill[]; onPay: (b: DueBill) => void; onAll: () => void; hidden: boolean }) {
  if (!bills.length) return (
    <button className="ribbon empty press" onClick={onAll}><CalendarClock size={16} /><span>বিল যোগ করুন: WiFi, Claude, Google Drive… শেষ দিনের আগে মনে করিয়ে দেবে</span></button>
  )
  const items = bills.slice(0, 12)
  const loop = items.length > 1 ? [...items, ...items] : items // repeat so the scroll can loop without a jump
  return (
    <div className="ribbon">
      <button className="rlabel press" onClick={onAll} aria-label="সব বিল"><CalendarClock size={15} /><b>বিল</b></button>
      <div className="rtrack">
        <div className={'rmove' + (items.length > 1 ? ' run' : '')} style={{ ['--n' as string]: items.length }}>
          {loop.map((b, i) => (
            <button key={i} className={'rchip' + (b.daysLeft <= 1 ? ' hot' : b.daysLeft <= 5 ? ' warm' : '')} onClick={() => { haptic('tap'); onPay(b) }} aria-hidden={i >= items.length}>
              <span className="rn">{b.name}</span><span className="ra">{hidden ? '৳ ••••' : fmt(b.amount)}</span><span className="rd">{dueLabel(b)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Square popup listing bills due tomorrow (or today). */
export function BillPopup({ bills, onClose, onPay }: { bills: DueBill[]; onClose: () => void; onPay: (b: DueBill) => void }) {
  const total = bills.reduce((s, b) => s + b.amount, 0)
  const tomorrow = bills.every(b => b.daysLeft === 1)
  return (
    <div className="bp-wrap" onClick={onClose} role="dialog" aria-label="বিলের রিমাইন্ডার">
      <div className="bp-card" onClick={e => e.stopPropagation()}>
        <button className="ny-x" onClick={onClose} aria-label="বন্ধ"><X size={18} /></button>
        <div className="bp-ic"><CalendarClock size={26} /></div>
        <div className="bp-when">{tomorrow ? 'আগামীকাল শেষ দিন' : 'বিলের শেষ দিন ঘনিয়ে এসেছে'}</div>
        <div className="bp-list">
          {bills.slice(0, 4).map(b => (
            <button key={b.key} className="bp-row press" onClick={() => onPay(b)}>
              <span className="n">{b.name}<small>{dueLabel(b)}</small></span><span className="a">{fmt(b.amount)}</span>
            </button>
          ))}
        </div>
        <div className="bp-total"><span>মোট</span><b>{fmt(total)}</b></div>
        <div className="bp-actions">
          <button className="ghostbtn press" onClick={onClose}>পরে</button>
          <button className="primary press" onClick={() => onPay(bills[0])}>এখনই দিন</button>
        </div>
      </div>
    </div>
  )
}
