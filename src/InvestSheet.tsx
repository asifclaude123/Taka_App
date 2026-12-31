import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownToLine, ArrowUpFromLine, ChevronLeft, ChevronRight, Pencil, Plus, Repeat, Trash2, TrendingUp, X } from 'lucide-react'
import { db, todayISO, uid, type Account, type InvestInfo, type Txn } from './db'
import { balanceOf, daysBetween, estProfitPerPeriod, groupOf, nextInstallmentDate, nextProfitDate, PROFIT_EVERY_LABEL, type ProfitEvery } from './ledger'
import { fmt } from './lib'
import { AccIcon } from './AccIcon'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'
import { ask, askDelete } from './confirm'
import TxnRow from './TxnRow'
import { shortTaka } from './charts'

export type InvView = { v: 'list' } | { v: 'detail'; id: string } | { v: 'form'; id?: string } | { v: 'action'; id: string; kind: 'deposit' | 'profit' | 'withdraw' }

interface Props {
  view: InvView
  push: (v: InvView) => void
  back: () => void
  closeAll: () => void
  toast: (m: string, undo?: () => void) => void
  onEditTxn: (t: Txn) => void
}

const dateText = (d?: string) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'নেই'
const toPaisa = (s: string) => Math.round((parseFloat(s.replace(/,/g, '')) || 0) * 100)

function useInvData() {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const txns = useLiveQuery(() => db.txns.toArray(), []) ?? []
  return { accounts, txns }
}

/** Per-investment numbers, all derived from transactions (nothing stored twice). */
function stats(a: Account, txns: Txn[], today: string) {
  const balance = balanceOf(a.id, a.opening, txns)
  const mine = txns.filter(t => t.accountId === a.id || t.toAccountId === a.id)
  const deposits = mine.filter(t => t.type === 'transfer' && t.toAccountId === a.id).reduce((s, t) => s + t.amount, 0)
  const withdrawals = mine.filter(t => t.type === 'transfer' && t.accountId === a.id).reduce((s, t) => s + t.amount, 0)
  const profit = mine.filter(t => t.type === 'profit' && t.accountId === a.id).reduce((s, t) => s + t.amount, 0)
  const reinvested = mine.filter(t => t.type === 'profit' && t.accountId === a.id && t.toAccountId === a.id).reduce((s, t) => s + t.amount, 0)
  const inv = a.inv
  const nextProfit = inv ? nextProfitDate(inv, today) : undefined
  const est = inv ? estProfitPerPeriod(balance, inv.ratePct, inv.profitEvery, inv.startDate, inv.maturityDate) : 0
  const matured = !!inv?.maturityDate && inv.maturityDate < today
  const daysLeft = inv?.maturityDate ? daysBetween(today, inv.maturityDate) : undefined
  const thisMonth = today.slice(0, 7)
  const paidThisMonth = mine.filter(t => t.type === 'transfer' && t.toAccountId === a.id && t.date.startsWith(thisMonth)).reduce((s, t) => s + t.amount, 0)
  const installmentDue = !!inv?.installment && !inv.closed && paidThisMonth < inv.installment
  const nextInst = inv?.installment && inv.installmentDay ? nextInstallmentDate(inv.installmentDay, today) : undefined
  return { balance, principal: a.opening + deposits - withdrawals, deposits, withdrawals, profit, reinvested, nextProfit, est, matured, daysLeft, paidThisMonth, installmentDue, nextInst, history: mine.sort((x, y) => y.date.localeCompare(x.date) || y.createdAt - x.createdAt) }
}

export default function InvestSheet({ view, push, back, closeAll, toast, onEditTxn }: Props) {
  const { accounts, txns } = useInvData()
  const drag = useDragClose(closeAll)
  const today = todayISO()
  const invs = accounts.filter(a => groupOf(a) === 'investment')
  const current = 'id' in view && view.id ? invs.find(a => a.id === view.id) : undefined

  const title = view.v === 'list' ? 'ইনভেস্টমেন্ট' : view.v === 'form' ? (view.id ? 'ইনভেস্টমেন্ট এডিট' : 'নতুন ইনভেস্টমেন্ট')
    : view.v === 'action' ? (view.kind === 'deposit' ? 'জমা / কিস্তি' : view.kind === 'profit' ? 'প্রফিট এন্ট্রি' : 'টাকা তুলুন') : current?.name ?? ''

  return (
    <>
      <div className="scrim" onClick={closeAll} />
      <div className="sheet tall" {...drag} role="dialog" aria-label={title}>
        <div className="grab" />
        <div className="sheet-head">
          {view.v === 'list' ? <span style={{ width: 40 }} /> : <button className="iconbtn big press" onClick={() => { haptic('tap'); back() }} aria-label="পেছনে"><ChevronLeft size={24} /></button>}
          <h3 style={{ flex: 1, textAlign: 'center' }}>{title}</h3>
          <button className="iconbtn big press" onClick={() => { haptic('tap'); closeAll() }} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll">
          {view.v === 'list' && <List invs={invs} txns={txns} today={today} push={push} />}
          {view.v === 'detail' && current && <Detail a={current} txns={txns} today={today} push={push} back={back} toast={toast} onEditTxn={onEditTxn} />}
          {view.v === 'form' && <Form a={view.id ? current : undefined} accounts={accounts} txns={txns} done={back} toast={toast} />}
          {view.v === 'action' && current && <Action a={current} kind={view.kind} accounts={accounts} txns={txns} done={back} toast={toast} />}
          {view.v !== 'list' && view.v !== 'form' && !current && <div className="empty">এই ইনভেস্টমেন্টটা আর নেই।</div>}
        </div>
      </div>
    </>
  )
}

function List({ invs, txns, today, push }: { invs: Account[]; txns: Txn[]; today: string; push: (v: InvView) => void }) {
  const open = invs.filter(a => !a.inv?.closed)
  const closed = invs.filter(a => a.inv?.closed)
  const total = invs.reduce((s, a) => s + balanceOf(a.id, a.opening, txns), 0)
  const Row = ({ a }: { a: Account }) => {
    const st = stats(a, txns, today)
    const tags = [
      st.matured && !a.inv?.closed ? 'মেয়াদ শেষ' : st.daysLeft !== undefined && st.daysLeft >= 0 ? `${st.daysLeft} দিন বাকি` : null,
      st.nextProfit ? `প্রফিট ${dateText(st.nextProfit)}` : null,
      st.installmentDue ? 'এ মাসের কিস্তি বাকি' : null,
    ].filter(Boolean)
    return (
      <button className="item press" onClick={() => { haptic('tap'); push({ v: 'detail', id: a.id }) }}>
        <div className="ic"><TrendingUp size={18} /></div>
        <div className="grow"><div className="t1">{a.name}{a.inv?.institution ? <span className="muted" style={{ fontWeight: 500 }}> · {a.inv.institution}</span> : null}</div><div className="t2">{tags.join(' · ') || (a.inv?.ratePct ? `${a.inv.ratePct}% বছরে` : 'বিস্তারিত দেখুন')}</div></div>
        <div style={{ textAlign: 'right' }}><div className="amt">{fmt(st.balance)}</div>{st.profit > 0 && <div className="t2" style={{ color: 'var(--green)' }}>+{fmt(st.profit)} প্রফিট</div>}</div>
        <ChevronRight size={16} className="muted" />
      </button>
    )
  }
  return (
    <>
      <div className="stat3" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div><span>মোট ইনভেস্টমেন্ট</span><b>{fmt(total)}</b></div>
        <div><span>এ পর্যন্ত মোট প্রফিট</span><b style={{ color: 'var(--green)' }}>{fmt(invs.reduce((s, a) => s + stats(a, txns, today).profit, 0))}</b></div>
      </div>
      <div className="eyebrow"><span>সক্রিয়</span><span>{open.length}টা</span></div>
      <div className="card list">
        {open.map(a => <Row key={a.id} a={a} />)}
        {!open.length && <div className="empty">এখনো কোনো ইনভেস্টমেন্ট নেই।</div>}
        <button className="addrow press" onClick={() => { haptic('tap'); push({ v: 'form' }) }}><Plus size={16} /> নতুন ইনভেস্টমেন্ট যোগ করুন</button>
      </div>
      {!!closed.length && (<>
        <div className="eyebrow"><span>বন্ধ / শেষ</span><span>{closed.length}টা</span></div>
        <div className="card list" style={{ opacity: .75 }}>{closed.map(a => <Row key={a.id} a={a} />)}</div>
      </>)}
    </>
  )
}

function Detail({ a, txns, today, push, back, toast, onEditTxn }: { a: Account; txns: Txn[]; today: string; push: (v: InvView) => void; back: () => void; toast: (m: string, undo?: () => void) => void; onEditTxn: (t: Txn) => void }) {
  const st = stats(a, txns, today)
  const inv = a.inv
  const act = (kind: 'deposit' | 'profit' | 'withdraw') => { haptic('tap'); push({ v: 'action', id: a.id, kind }) }

  const toggleClosed = async () => {
    const closing = !inv?.closed
    if (closing && st.balance !== 0 && !(await ask({ title: `${a.name} বন্ধ করবেন?`, body: `এখনো ${fmt(st.balance)} রয়ে গেছে। আগে "তুলুন" দিয়ে টাকা কোনো অ্যাকাউন্টে নিলে হিসাব ঠিক থাকবে। তবু বন্ধ করবেন?`, yes: 'হ্যাঁ, বন্ধ', no: 'না', danger: true }))) return
    await db.accounts.update(a.id, { inv: { ...(inv as InvestInfo), closed: closing } })
    haptic('success'); toast(closing ? `${a.name} বন্ধ হিসেবে রাখা হলো` : `${a.name} আবার সক্রিয়`)
  }
  const remove = async () => {
    if (st.history.length) return toast('লেনদেন আছে, তাই মুছা যাবে না। "বন্ধ করুন" ব্যবহার করুন।')
    if (!(await askDelete(`${a.name} ইনভেস্টমেন্টটা মুছে যাবে।`))) return
    const before = a
    await db.accounts.delete(a.id)
    toast(`${a.name} মুছে ফেলা হলো`, () => db.accounts.put(before))
    back()
  }

  return (
    <>
      <div className="hero invest" style={{ marginBottom: 12 }}>
        <div className="lab hrow"><span>{inv?.institution || 'ইনভেস্টমেন্ট'}</span><span className="chip-s">{inv?.closed ? 'বন্ধ' : st.matured ? 'মেয়াদ শেষ' : 'সক্রিয়'}</span></div>
        <div style={{ fontSize: 12, opacity: .75, marginTop: 6 }}>বর্তমান মূলধন</div>
        <div className="big" style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 42, color: 'var(--lime)', margin: '0 0 10px' }}>{fmt(st.balance)}</div>
        {st.balance > 0 && (
          <div className="capbar" aria-label="মূলধনের ভাগ">
            <i className="own" style={{ width: Math.max(0, Math.min(100, (Math.max(0, st.principal) / st.balance) * 100)) + '%' }} />
            <i className="re" style={{ width: Math.max(0, Math.min(100, (st.reinvested / st.balance) * 100)) + '%' }} />
          </div>
        )}
        <div className="row">
          <div><span><i className="dot own" />নিজের জমা</span><b>{fmt(st.principal)}</b></div>
          <div><span><i className="dot re" />রিইনভেস্ট</span><b>{fmt(st.reinvested)}</b></div>
          <div><span>প্রফিট তুলেছেন</span><b>{fmt(st.profit - st.reinvested)}</b></div>
        </div>
        <div style={{ fontSize: 12, opacity: .8, marginTop: 8 }}>মোট প্রফিট পেয়েছেন {fmt(st.profit)}{st.balance > 0 && st.profit > 0 ? ` · মূলধনের ${((st.profit / Math.max(1, st.principal)) * 100).toFixed(1)}%` : ''}</div>
      </div>

      <div className="actions3">
        <button className="press" onClick={() => act('deposit')}><ArrowDownToLine size={20} /><span>জমা/কিস্তি</span></button>
        <button className="press" onClick={() => act('profit')}><TrendingUp size={20} /><span>প্রফিট</span></button>
        <button className="press" onClick={() => act('withdraw')} disabled={st.balance <= 0}><ArrowUpFromLine size={20} /><span>তুলুন</span></button>
      </div>

      <div className="card list" style={{ marginTop: 12 }}>
        <Info label="শুরু" value={dateText(inv?.startDate)} />
        <Info label="মেয়াদ শেষ" value={inv?.maturityDate ? `${dateText(inv.maturityDate)}${st.daysLeft !== undefined ? (st.daysLeft >= 0 ? ` · ${st.daysLeft} দিন বাকি` : ' · শেষ হয়েছে') : ''}` : 'নির্দিষ্ট না'} />
        <Info label="প্রফিট" value={inv?.profitEvery ? `${PROFIT_EVERY_LABEL[inv.profitEvery]}${st.nextProfit ? ` · পরের ${dateText(st.nextProfit)}` : ''}` : 'নির্দিষ্ট না'} />
        <Info label="রেট" value={inv?.ratePct ? `${inv.ratePct}% বছরে${st.est ? ` · প্রতিবার আনুমানিক ${fmt(st.est)}` : ''}` : 'নির্দিষ্ট না'} />
        <Info label="কিস্তি" value={inv?.installment ? `${fmt(inv.installment)} প্রতি মাসে${inv.installmentDay ? `, ${inv.installmentDay} তারিখে` : ''} · ${st.installmentDue ? `এ মাসে বাকি ${fmt(inv.installment - st.paidThisMonth)}` : 'এ মাসে দেওয়া হয়েছে'}` : 'নেই'} warn={st.installmentDue} />
      </div>

      {st.history.some(t => t.type === 'profit') && (<>
        <div className="eyebrow"><span>প্রফিটের ইতিহাস</span><span className="legend"><i className="re" />রিইনভেস্ট <i className="own" />তোলা</span></div>
        <div className="card cardpad"><ProfitHistory txns={st.history.filter(t => t.type === 'profit')} id={a.id} /></div>
      </>)}

      <div className="eyebrow"><span>লেনদেন</span><span>{st.history.length}টা</span></div>
      <div className="card list">
        {st.history.map(t => <TxnRow key={t.id} t={t} onClick={() => onEditTxn(t)} showDate />)}
        {!st.history.length && <div className="empty">এখনো কোনো লেনদেন নেই।</div>}
      </div>

      <div className="card list" style={{ marginTop: 12 }}>
        <button className="addrow press" onClick={() => { haptic('tap'); push({ v: 'form', id: a.id }) }}><Pencil size={16} /> তথ্য এডিট করুন</button>
        <button className="addrow press" onClick={toggleClosed}><Repeat size={16} /> {inv?.closed ? 'আবার সক্রিয় করুন' : 'বন্ধ / মেয়াদ শেষ হিসেবে রাখুন'}</button>
        <button className="addrow press" style={{ color: 'var(--expense)' }} onClick={remove}><Trash2 size={16} /> মুছে ফেলুন</button>
      </div>
    </>
  )
}

/** Profit received per date, split into what was reinvested and what was taken out. */
function ProfitHistory({ txns, id }: { txns: Txn[]; id: string }) {
  const by = new Map<string, { re: number; out: number }>()
  for (const t of txns) { const k = t.date.slice(0, 7); const c = by.get(k) ?? { re: 0, out: 0 }; if (t.toAccountId === id) c.re += t.amount; else c.out += t.amount; by.set(k, c) }
  const rows = [...by.entries()].sort((x, y) => x[0].localeCompare(y[0])).slice(-12)
  const max = Math.max(1, ...rows.map(([, v]) => v.re + v.out))
  return (
    <div className="phist">
      {rows.map(([m, v]) => (
        <div key={m} className="ph">
          <span className="pv">{shortTaka(v.re + v.out)}</span>
          <div className="pbar"><i className="out" style={{ height: (v.out / max) * 100 + '%' }} /><i className="re" style={{ height: (v.re / max) * 100 + '%' }} /></div>
          <span className="pl">{new Date(m + '-01T00:00:00').toLocaleDateString('en-GB', { month: 'short' })}</span>
        </div>
      ))}
    </div>
  )
}

const Info = ({ label, value, warn }: { label: string; value: string; warn?: boolean }) => (
  <div className="field"><label>{label}</label><span style={{ flex: 1, fontWeight: 600, color: warn ? 'var(--expense)' : undefined }}>{value}</span></div>
)

const EVERY: ProfitEvery[] = ['monthly', 'quarterly', 'half', 'yearly', 'maturity']

function Form({ a, accounts, txns, done, toast }: { a?: Account; accounts: Account[]; txns: Txn[]; done: () => void; toast: (m: string, undo?: () => void) => void }) {
  const inv = a?.inv
  const [name, setName] = useState(a?.name ?? '')
  const [institution, setInstitution] = useState(inv?.institution ?? '')
  const [startDate, setStartDate] = useState(inv?.startDate ?? todayISO())
  const [maturityDate, setMaturityDate] = useState(inv?.maturityDate ?? '')
  const [every, setEvery] = useState<ProfitEvery | undefined>(inv?.profitEvery)
  const [rate, setRate] = useState(inv?.ratePct ? String(inv.ratePct) : '')
  const [inst, setInst] = useState(inv?.installment ? String(inv.installment / 100) : '')
  const [instDay, setInstDay] = useState(inv?.installmentDay ? String(inv.installmentDay) : '')
  const [opening, setOpening] = useState(a ? String(a.opening / 100) : '')
  const [source, setSource] = useState<string>('already') // 'already' or an account id (new only)
  const [busy, setBusy] = useState(false)
  const payFrom = accounts.filter(x => !x.archived && (groupOf(x) === 'main' || groupOf(x) === 'savings'))

  const save = async () => {
    if (!name.trim()) return toast('নাম দিন')
    if (maturityDate && maturityDate < startDate) return toast('মেয়াদ শেষের তারিখ শুরুর আগে হতে পারে না')
    const day = instDay ? Math.round(Number(instDay)) : undefined
    if (day !== undefined && (day < 1 || day > 31)) return toast('কিস্তির তারিখ ১ থেকে ৩১ এর মধ্যে দিন')
    const ratePct = rate ? Number(rate) : undefined
    if (ratePct !== undefined && (Number.isNaN(ratePct) || ratePct < 0 || ratePct > 100)) return toast('রেট ০ থেকে ১০০ এর মধ্যে দিন')
    const info: InvestInfo = {
      institution: institution.trim() || undefined, startDate, maturityDate: maturityDate || undefined,
      profitEvery: every, ratePct, installment: inst ? toPaisa(inst) || undefined : undefined, installmentDay: day, closed: inv?.closed,
    }
    const amount = toPaisa(opening)
    if (amount < 0) return toast('টাকার অঙ্ক ঠিক নেই')
    setBusy(true)
    try {
      if (a) {
        await db.accounts.update(a.id, { name: name.trim(), inv: info, opening: amount })
        haptic('success'); toast('সেভ হয়েছে')
      } else {
        const id = uid(), now = Date.now()
        const order = Math.max(100, ...accounts.map(x => x.order)) + 1
        await db.transaction('rw', db.accounts, db.txns, async () => {
          await db.accounts.add({ id, name: name.trim(), kind: 'investment', opening: source === 'already' ? amount : 0, order, inv: info })
          if (source !== 'already' && amount > 0) await db.txns.add({ id: uid(), type: 'transfer', amount, accountId: source, toAccountId: id, date: startDate > todayISO() ? todayISO() : startDate, note: 'ইনভেস্টমেন্ট শুরু', createdAt: now, updatedAt: now })
        })
        haptic('success'); toast(`${name.trim()} যোগ হলো`)
      }
      done()
    } finally { setBusy(false) }
  }

  const hasTxns = !!a && txns.some(t => t.accountId === a.id || t.toAccountId === a.id)
  return (
    <div className="form">
      <div className="card list">
        <div className="field"><label>নাম *</label><input value={name} onChange={e => setName(e.target.value)} placeholder="যেমন: DPS, FDR, সঞ্চয়পত্র" /></div>
        <div className="field"><label>প্রতিষ্ঠান</label><input value={institution} onChange={e => setInstitution(e.target.value)} placeholder="যেমন: City Bank" /></div>
        <div className="field"><label>শুরু</label><input type="date" value={startDate} onChange={e => setStartDate(e.target.value || todayISO())} /></div>
        <div className="field"><label>মেয়াদ শেষ</label><input type="date" value={maturityDate} min={startDate} onChange={e => setMaturityDate(e.target.value)} /></div>
        <div className="field"><label>রেট (%)</label><input inputMode="decimal" value={rate} onChange={e => setRate(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="বছরে, যেমন 9.5" /></div>
      </div>

      <div className="glabel">প্রফিট কত দিন পরপর আসে</div>
      <div className="chips">{EVERY.map(k => <button key={k} className={'chip press' + (every === k ? ' on' : '')} onClick={() => { haptic('tick'); setEvery(every === k ? undefined : k) }}>{PROFIT_EVERY_LABEL[k]}</button>)}</div>

      <div className="glabel">নিয়মিত কিস্তি (DPS হলে)</div>
      <div className="card list">
        <div className="field"><label>প্রতি মাসে ৳</label><input inputMode="decimal" value={inst} onChange={e => setInst(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="না থাকলে খালি রাখুন" /></div>
        <div className="field"><label>কত তারিখে</label><input inputMode="numeric" value={instDay} onChange={e => setInstDay(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))} placeholder="১-৩১" /></div>
      </div>

      <div className="glabel">{a ? 'আগে থেকে ইনভেস্ট করা টাকা (অ্যাপের বাইরে দেওয়া)' : 'শুরুর টাকা'}</div>
      <div className="card list">
        <div className="field"><label>৳</label><input inputMode="decimal" value={opening} onChange={e => setOpening(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" /></div>
      </div>
      {a && hasTxns && <p className="foot" style={{ textAlign: 'left', margin: '6px 4px 0' }}>অ্যাপে করা জমা/প্রফিট/তোলা এর বাইরে আলাদা হিসাব হয়, এটা বদলালে শুধু শুরুর অঙ্ক বদলাবে।</p>}
      {!a && (<>
        <div className="glabel">এই টাকা কোথা থেকে?</div>
        <div className="chips">
          <button className={'chip press' + (source === 'already' ? ' on' : '')} onClick={() => { haptic('tick'); setSource('already') }}>আগে থেকেই ইনভেস্ট করা</button>
          {payFrom.map(x => <button key={x.id} className={'chip press' + (source === x.id ? ' on' : '')} onClick={() => { haptic('tick'); setSource(x.id) }}>{x.name} থেকে</button>)}
        </div>
        <p className="foot" style={{ textAlign: 'left', margin: '6px 4px 0' }}>"আগে থেকেই ইনভেস্ট করা" বাছলে কোনো অ্যাকাউন্ট থেকে টাকা কাটবে না। কোনো অ্যাকাউন্ট বাছলে সেখান থেকে কেটে এখানে জমা হবে।</p>
      </>)}
      <button className="primary press" disabled={busy} onClick={save}>সেভ করুন</button>
    </div>
  )
}

function Action({ a, kind, accounts, txns, done, toast }: { a: Account; kind: 'deposit' | 'profit' | 'withdraw'; accounts: Account[]; txns: Txn[]; done: () => void; toast: (m: string, undo?: () => void) => void }) {
  const balance = balanceOf(a.id, a.opening, txns)
  const st = stats(a, txns, todayISO())
  const others = accounts.filter(x => !x.archived && (groupOf(x) === 'main' || groupOf(x) === 'savings'))
  const defaultAmt = kind === 'deposit' && a.inv?.installment ? String(a.inv.installment / 100) : ''
  const [amount, setAmount] = useState(defaultAmt)
  const [date, setDate] = useState(todayISO())
  const [note, setNote] = useState('')
  const [target, setTarget] = useState<string | undefined>(kind === 'profit' ? others[0]?.id : undefined)
  // profit only: how much of it goes back in (the rest goes to the chosen account)
  const [reMode, setReMode] = useState<'all' | 'half' | 'none' | 'custom'>('all')
  const [reCustom, setReCustom] = useState('')
  const [busy, setBusy] = useState(false)
  const paisa = toPaisa(amount)
  const est = useMemo(() => estProfitPerPeriod(balance, a.inv?.ratePct, a.inv?.profitEvery, a.inv?.startDate, a.inv?.maturityDate), [balance, a.inv])
  const reAmt = kind !== 'profit' ? 0 : reMode === 'all' ? paisa : reMode === 'none' ? 0 : reMode === 'half' ? Math.round(paisa / 2) : Math.min(paisa, toPaisa(reCustom))
  const outAmt = paisa - reAmt
  const needTarget = kind !== 'profit' || outAmt > 0

  const save = async () => {
    if (paisa <= 0) return toast('টাকার অঙ্ক দিন')
    if (needTarget && !target) return toast(kind === 'deposit' ? 'কোথা থেকে টাকা যাবে বাছুন' : 'কোথায় টাকা যাবে বাছুন')
    if (kind === 'withdraw' && paisa > balance) return toast(`এখানে আছে ${fmt(balance)}, এর বেশি তোলা যাবে না`)
    setBusy(true)
    try {
      const now = Date.now()
      const base = { date, note: note.trim() || undefined, createdAt: now, updatedAt: now }
      const add: Txn[] = kind === 'deposit'
        ? [{ id: uid(), type: 'transfer', amount: paisa, accountId: target!, toAccountId: a.id, ...base }]
        : kind === 'withdraw'
          ? [{ id: uid(), type: 'transfer', amount: paisa, accountId: a.id, toAccountId: target!, ...base }]
          : [
              ...(reAmt > 0 ? [{ id: uid(), type: 'profit' as const, amount: reAmt, accountId: a.id, toAccountId: a.id, ...base }] : []),
              ...(outAmt > 0 ? [{ id: uid(), type: 'profit' as const, amount: outAmt, accountId: a.id, toAccountId: target!, ...base }] : []),
            ]
      await db.txns.bulkAdd(add)
      haptic('success')
      const dest = accounts.find(x => x.id === target)?.name
      const msg = kind === 'deposit' ? `${fmt(paisa)} ${a.name}-এ জমা হলো` : kind === 'withdraw' ? `${fmt(paisa)} ${dest}-এ গেল`
        : reAmt && outAmt ? `প্রফিট ${fmt(paisa)}: ${fmt(reAmt)} রিইনভেস্ট, ${fmt(outAmt)} ${dest}-এ` : reAmt ? `${fmt(paisa)} প্রফিট রিইনভেস্ট হলো, মূলধন বাড়ল` : `${fmt(paisa)} প্রফিট ${dest}-এ গেল`
      toast(msg, () => db.txns.bulkDelete(add.map(t => t.id)))
      if (kind === 'withdraw' && paisa === balance && !a.inv?.closed && await ask({ title: 'সব টাকা তোলা হলো', body: `${a.name} কি বন্ধ / মেয়াদ শেষ হিসেবে রাখবেন? পরে আবার চালু করা যাবে।`, yes: 'হ্যাঁ, বন্ধ', no: 'না, চালু থাকুক' })) {
        await db.accounts.update(a.id, { inv: { ...(a.inv as InvestInfo), closed: true } })
      }
      done()
    } finally { setBusy(false) }
  }

  return (
    <div className="form">
      <div className="muted" style={{ fontSize: 13, textAlign: 'center' }}>{a.name} · এখন আছে {fmt(balance)}</div>
      <input className="bigamount" inputMode="decimal" autoFocus value={amount} placeholder="৳0" onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} />
      {kind === 'profit' && est > 0 && <button className="link" style={{ display: 'block', margin: '0 auto' }} onClick={() => setAmount(String(est / 100))}>আনুমানিক {fmt(est)} বসান</button>}
      {kind === 'withdraw' && balance > 0 && (
        <div className="chips" style={{ justifyContent: 'center' }}>
          <button className="chip" onClick={() => setAmount(String(balance / 100))}>সব তুলুন · {fmt(balance)}</button>
          {st.reinvested > 0 && st.reinvested < balance && <button className="chip" onClick={() => setAmount(String(st.reinvested / 100))}>রিইনভেস্ট করা প্রফিট · {fmt(st.reinvested)}</button>}
        </div>
      )}

      {kind === 'profit' && (<>
        <div className="glabel">কতটা রিইনভেস্ট করবেন</div>
        <div className="seg">
          {([['all', 'সব'], ['half', 'অর্ধেক'], ['none', 'কিছুই না'], ['custom', 'নিজে লিখি']] as const).map(([k, l]) => <button key={k} className={reMode === k ? 'on' : ''} onClick={() => { haptic('tick'); setReMode(k) }}>{l}</button>)}
        </div>
        {reMode === 'custom' && <div className="moneyfield small" style={{ marginTop: 8 }}><span>৳</span><input inputMode="decimal" value={reCustom} placeholder="রিইনভেস্টের অঙ্ক" onChange={e => setReCustom(e.target.value.replace(/[^0-9.]/g, ''))} /></div>}
        {paisa > 0 && (
          <div className="splitbar">
            <div className="sb"><i className="re" style={{ width: (reAmt / paisa) * 100 + '%' }} /><i className="out" style={{ width: (outAmt / paisa) * 100 + '%' }} /></div>
            <div className="sl"><span><i className="dot re" />রিইনভেস্ট {fmt(reAmt)}</span><span><i className="dot out" />তুলবেন {fmt(outAmt)}</span></div>
            {reAmt > 0 && <div className="sn">মূলধন হবে {fmt(balance + reAmt)}</div>}
          </div>
        )}
      </>)}

      {needTarget && (<>
        <div className="glabel">{kind === 'deposit' ? 'কোথা থেকে যাবে' : kind === 'withdraw' ? 'কোথায় যাবে' : 'বাকি প্রফিট কোথায় যাবে'}</div>
        <div className="accgrid">
          {others.map(x => (
            <button key={x.id} className={'acc press' + (target === x.id ? ' on' : '')} onClick={() => { haptic('tick'); setTarget(x.id) }}><AccIcon kind={x.kind} size={16} /><span>{x.name}</span></button>
          ))}
        </div>
      </>)}
      {kind === 'profit' && <p className="foot" style={{ textAlign: 'left', margin: '8px 4px 0' }}>রিইনভেস্ট করা প্রফিট এই ইনভেস্টমেন্টের মূলধনে যোগ হয়। প্রফিট বাজেটের আয়ে গোনা হয় না।</p>}

      <div className="card list" style={{ marginTop: 12 }}>
        <div className="field"><label>তারিখ</label><input type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value || todayISO())} /></div>
        <div className="field"><label>নোট</label><input value={note} onChange={e => setNote(e.target.value)} placeholder="ঐচ্ছিক" /></div>
      </div>
      <button className="primary press" disabled={busy || paisa <= 0 || (needTarget && !target)} onClick={save}>সেভ করুন</button>
    </div>
  )
}
