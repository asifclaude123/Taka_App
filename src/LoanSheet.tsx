import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, HandCoins, Plus, Trash2, X } from 'lucide-react'
import { db, todayISO, uid, type Account, type Txn } from './db'
import { balanceOf, groupOf } from './ledger'
import { fmt } from './lib'
import { AccIcon } from './AccIcon'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'
import { ask, askDelete } from './confirm'
import TxnRow from './TxnRow'

/*
 * ধার-দেনা. Each person is an account of kind 'loan', and money given or taken is an ordinary
 * transfer between that person and one of your accounts. So nothing new is stored, sync works as
 * before, and the person's balance is: positive = they owe you, negative = you owe them.
 * Loan accounts are their own group, so they never count in the current balance.
 */
export type LoanView = { v: 'list' } | { v: 'person'; id: string } | { v: 'act'; id: string; kind: Act }
type Act = 'lend' | 'got' | 'borrow' | 'paid'
const ACT: Record<Act, { label: string; hint: string; fromPerson: boolean }> = {
  lend: { label: 'ধার দিলাম', hint: 'কোথা থেকে দিলেন', fromPerson: false },
  got: { label: 'ফেরত পেলাম', hint: 'কোথায় এলো', fromPerson: true },
  borrow: { label: 'ধার নিলাম', hint: 'কোথায় এলো', fromPerson: true },
  paid: { label: 'ফেরত দিলাম', hint: 'কোথা থেকে দিলেন', fromPerson: false },
}
const status = (b: number) => b > 0 ? `আপনি পাবেন ${fmt(b)}` : b < 0 ? `আপনি দেবেন ${fmt(-b)}` : 'হিসাব শোধ'

interface Props { view: LoanView; push: (v: LoanView) => void; back: () => void; closeAll: () => void; toast: (m: string, undo?: () => void) => void; onEditTxn: (t: Txn) => void }

export default function LoanSheet({ view, push, back, closeAll, toast, onEditTxn }: Props) {
  const drag = useDragClose(closeAll)
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const txns = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const people = accounts.filter(a => groupOf(a) === 'loan')
  const person = 'id' in view ? people.find(a => a.id === view.id) : undefined
  const title = view.v === 'act' ? ACT[view.kind].label : 'ধার-দেনা'

  return (
    <>
      <div className="scrim" onClick={closeAll} />
      <div className="sheet tall" {...drag} role="dialog" aria-label={title}>
        <div className="grab" />
        <div className="sheet-head">
          {view.v === 'list' ? <span className="iconbtn big"><HandCoins size={20} /></span> : <button className="iconbtn big press" onClick={() => { haptic('tap'); back() }} aria-label="পেছনে"><ChevronLeft size={24} /></button>}
          <h3 style={{ flex: 1, textAlign: 'center' }}>{title}</h3>
          <button className="iconbtn big press" onClick={() => { haptic('tap'); closeAll() }} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll">
          {view.v === 'list' && <List people={people} txns={txns} push={push} toast={toast} />}
          {view.v === 'person' && person && <Person a={person} txns={txns} push={push} back={back} toast={toast} onEditTxn={onEditTxn} />}
          {view.v === 'act' && person && <ActForm a={person} kind={view.kind} accounts={accounts} txns={txns} done={back} toast={toast} />}
          {view.v !== 'list' && !person && <div className="empty">এই হিসাবটা আর নেই।</div>}
        </div>
      </div>
    </>
  )
}

function List({ people, txns, push, toast }: { people: Account[]; txns: Txn[]; push: (v: LoanView) => void; toast: (m: string) => void }) {
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const bal = (a: Account) => balanceOf(a.id, a.opening, txns)
  const open = people.filter(a => !a.archived)
  const done = people.filter(a => a.archived)
  const get = open.reduce((s, a) => s + Math.max(0, bal(a)), 0)
  const give = open.reduce((s, a) => s + Math.max(0, -bal(a)), 0)

  const add = async () => {
    const n = name.trim()
    if (!n) return
    if (people.some(p => p.name.toLowerCase() === n.toLowerCase() && !p.archived)) return toast(`${n} আগেই আছে`)
    const id = uid()
    await db.accounts.add({ id, name: n, kind: 'loan', opening: 0, order: 300 + people.length })
    haptic('success'); setName(''); setAdding(false)
    push({ v: 'person', id })
  }

  const Row = ({ a }: { a: Account }) => {
    const b = bal(a)
    return (
      <button className="item press" onClick={() => { haptic('tap'); push({ v: 'person', id: a.id }) }}>
        <div className={'ic avatar ' + (b > 0 ? 'in' : b < 0 ? 'out' : '')}>{a.name.slice(0, 1).toUpperCase()}</div>
        <div className="grow"><div className="t1">{a.name}</div><div className="t2">{status(b)}</div></div>
        {b !== 0 && <div className={'amt ' + (b > 0 ? 'pos' : 'neg')}>{fmt(Math.abs(b))}</div>}
        <ChevronRight size={16} className="muted" />
      </button>
    )
  }

  return (
    <>
      <div className="loantiles">
        <div className="lt in"><span><ArrowDownLeft size={14} /> আপনি পাবেন</span><b>{fmt(get)}</b></div>
        <div className="lt out"><span><ArrowUpRight size={14} /> আপনি দেবেন</span><b>{fmt(give)}</b></div>
      </div>
      <div className="card list">
        {open.map(a => <Row key={a.id} a={a} />)}
        {!open.length && !adding && <div className="empty">কাউকে ধার দিলে বা কারো কাছ থেকে নিলে এখানে লিখে রাখুন।</div>}
        {adding ? (
          <div className="addperson">
            <input autoFocus value={name} placeholder="নাম, যেমন: রাফি" onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} />
            <button className="iconbtn big press" onClick={add} aria-label="যোগ করুন" disabled={!name.trim()}><Check size={20} /></button>
          </div>
        ) : (
          <button className="addrow" onClick={() => { haptic('tap'); setAdding(true) }}><Plus size={16} /> নতুন মানুষ যোগ করুন</button>
        )}
      </div>
      {done.length > 0 && (<>
        <div className="eyebrow"><span>শেষ হওয়া হিসাব</span></div>
        <div className="card list">{done.map(a => <Row key={a.id} a={a} />)}</div>
      </>)}
      <p className="foot">ধার-দেনা কারেন্ট ব্যালেন্সে গোনা হয় না। দেওয়ার সময় টাকা আপনার অ্যাকাউন্ট থেকে কমে, ফেরত পেলে আবার যোগ হয়।</p>
    </>
  )
}

function Person({ a, txns, push, back, toast, onEditTxn }: { a: Account; txns: Txn[]; push: (v: LoanView) => void; back: () => void; toast: (m: string, undo?: () => void) => void; onEditTxn: (t: Txn) => void }) {
  const b = balanceOf(a.id, a.opening, txns)
  const hist = txns.filter(t => t.accountId === a.id || t.toAccountId === a.id).sort((x, y) => y.date.localeCompare(x.date) || y.createdAt - x.createdAt)
  const [nm, setNm] = useState(a.name)
  useEffect(() => setNm(a.name), [a.name])
  const act = (k: Act) => { haptic('tap'); push({ v: 'act', id: a.id, kind: k }) }

  const remove = async () => {
    if (hist.length || a.opening) {
      if (b !== 0) return toast('আগে হিসাব শোধ করুন, তারপর সরানো যাবে')
      if (!(await ask({ title: 'হিসাব শেষ?', body: `${a.name}-এর হিসাব "শেষ হওয়া হিসাব"-এ চলে যাবে। লেনদেনগুলো থেকে যাবে।`, yes: 'হ্যাঁ', no: 'না' }))) return
      await db.accounts.update(a.id, { archived: true }); haptic('success'); toast(`${a.name}-এর হিসাব শেষ`, () => db.accounts.update(a.id, { archived: false })); back(); return
    }
    if (!(await askDelete(`${a.name} তালিকা থেকে মুছে যাবে।`))) return
    await db.accounts.delete(a.id); back()
  }

  return (
    <>
      <div className={'loanhero ' + (b > 0 ? 'in' : b < 0 ? 'out' : '')}>
        <input className="ed pname" value={nm} onChange={e => setNm(e.target.value)} onBlur={() => { const t = nm.trim(); if (t && t !== a.name) db.accounts.update(a.id, { name: t }); else setNm(a.name) }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} aria-label="নাম" />
        <div className="lbal">{b === 0 ? '৳0' : fmt(Math.abs(b))}</div>
        <div className="lstat">{b > 0 ? 'আপনি পাবেন' : b < 0 ? 'আপনি দেবেন' : 'হিসাব শোধ'}</div>
      </div>
      <div className="actions4">
        <button className="press" onClick={() => act('lend')}><ArrowUpRight size={18} />ধার দিলাম</button>
        <button className="press" onClick={() => act('got')} disabled={b <= 0}><ArrowDownLeft size={18} />ফেরত পেলাম</button>
        <button className="press" onClick={() => act('borrow')}><ArrowDownLeft size={18} />ধার নিলাম</button>
        <button className="press" onClick={() => act('paid')} disabled={b >= 0}><ArrowUpRight size={18} />ফেরত দিলাম</button>
      </div>
      <div className="eyebrow"><span>লেনদেন</span>{a.archived && <button onClick={() => db.accounts.update(a.id, { archived: false })}>আবার চালু করুন</button>}</div>
      <div className="card list">
        {hist.map(t => <TxnRow key={t.id} t={t} onClick={() => onEditTxn(t)} showDate />)}
        {!hist.length && <div className="empty">এখনো কিছু নেই। উপরের বাটন দিয়ে শুরু করুন।</div>}
      </div>
      {!a.archived && <button className="link danger" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: '14px auto 0' }} onClick={remove}><Trash2 size={15} />{hist.length ? 'হিসাব শেষ করুন' : 'মুছে দিন'}</button>}
    </>
  )
}

function ActForm({ a, kind, accounts, txns, done, toast }: { a: Account; kind: Act; accounts: Account[]; txns: Txn[]; done: () => void; toast: (m: string, undo?: () => void) => void }) {
  const b = balanceOf(a.id, a.opening, txns)
  const cfg = ACT[kind]
  const mine = accounts.filter(x => !x.archived && (groupOf(x) === 'main' || groupOf(x) === 'savings'))
  // settle-up actions start with the full amount due
  const [amount, setAmount] = useState(kind === 'got' && b > 0 ? String(b / 100) : kind === 'paid' && b < 0 ? String(-b / 100) : '')
  const [acc, setAcc] = useState<string | undefined>(mine[0]?.id)
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLInputElement>(null)
  const paisa = Math.round((parseFloat(amount) || 0) * 100)

  const save = async () => {
    if (paisa <= 0 || !acc || busy) return
    const due = kind === 'got' ? b : kind === 'paid' ? -b : Infinity
    if (paisa > due && !(await ask({ title: 'বেশি হয়ে যাচ্ছে', body: `${a.name}-এর সাথে বাকি ${fmt(due)}। ${fmt(paisa)} লিখলে হিসাব উল্টে যাবে। ঠিক আছে?`, yes: 'হ্যাঁ, সেভ করুন', no: 'না' }))) return
    setBusy(true)
    try {
      const now = Date.now()
      const t: Txn = { id: uid(), type: 'transfer', amount: paisa, accountId: cfg.fromPerson ? a.id : acc, toAccountId: cfg.fromPerson ? acc : a.id, date, note: note.trim() || undefined, createdAt: now, updatedAt: now }
      await db.txns.add(t)
      haptic('success')
      toast(`${a.name}: ${cfg.label} ${fmt(paisa)}`, () => db.txns.delete(t.id))
      done()
    } finally { setBusy(false) }
  }

  return (
    <div className="form">
      <div className="muted" style={{ fontSize: 13, textAlign: 'center' }}>{a.name} · {status(b)}</div>
      <input ref={ref} className="bigamount" inputMode="decimal" autoFocus value={amount} placeholder="৳0" onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
      <div className="glabel">{cfg.hint}</div>
      <div className="accgrid">
        {mine.map(x => <button key={x.id} className={'acc press' + (acc === x.id ? ' on' : '')} onClick={() => { haptic('tick'); setAcc(x.id) }}><AccIcon kind={x.kind} size={16} /><span>{x.name}</span></button>)}
      </div>
      <div className="card list" style={{ marginTop: 12 }}>
        <div className="field"><label>তারিখ</label><input type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value || todayISO())} /></div>
        <div className="field"><label>নোট</label><input value={note} onChange={e => setNote(e.target.value)} placeholder="ঐচ্ছিক, যেমন: বাইক সার্ভিসের জন্য" /></div>
      </div>
      <button className="primary press" disabled={busy || paisa <= 0 || !acc} onClick={save}>সেভ করুন</button>
    </div>
  )
}
