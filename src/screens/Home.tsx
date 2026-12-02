import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Txn } from '../db'
import { balanceOf, fmt, monthLabel, spentByLine, usePlanData } from '../lib'
import TxnRow from '../TxnRow'
import { FileUp } from 'lucide-react'
import { daysSinceBackup, doExport, ImportButton } from '../backup'
import { useSyncState } from '../sync'
import { statusText } from '../SyncCard'
import { ChevronRight, Cloud, CloudOff, Eye, EyeOff, Plus, Undo2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { haptic } from '../haptics'

export default function Home({ month, onEdit, goBudget, toast, onAccounts, onSave }: { month: string; onEdit: (t: Txn) => void; goBudget: () => void; toast: (m: string) => void; onAccounts: () => void; onSave: (dir: 'in' | 'out') => void }) {
  const [shown, setShown] = useState(false)
  const toggle = (e: React.MouseEvent) => { e.stopPropagation(); haptic('tap'); setShown(v => !v) }
  const mask = (p: number) => shown ? fmt(p) : '৳ ••••••'
  const cardsRef = useRef<HTMLDivElement>(null)
  const [card, setCard] = useState(0)
  const onCardsScroll = () => { const el = cardsRef.current; if (!el) return; const i = Math.round(el.scrollLeft / el.clientWidth); if (i !== card) { setCard(i); haptic('tick') } }
  const goCard = (i: number) => cardsRef.current?.scrollTo({ left: i * (cardsRef.current?.clientWidth ?? 0), behavior: 'smooth' })
  const txnCount = useLiveQuery(() => db.txns.count(), [])
  const groupCount = useLiveQuery(() => db.groups.count(), [])
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const recent = useLiveQuery(() => db.txns.orderBy('date').reverse().limit(8).toArray(), []) ?? []
  const pd = usePlanData(month)
  const sync = useSyncState()

  const isSav = new Set(accounts.filter(a => a.kind === 'savings').map(a => a.id))
  const total = accounts.filter(a => !isSav.has(a.id)).reduce((s, a) => s + balanceOf(a.id, a.opening, all), 0)
  const savBal = accounts.filter(a => isSav.has(a.id)).reduce((s, a) => s + balanceOf(a.id, a.opening, all), 0)
  const mt = pd?.monthTxns ?? []
  const income = mt.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const spent = mt.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const expected = (pd?.incomes ?? []).reduce((s, i) => s + i.expected, 0)
  const planned = expected - (pd?.lines ?? []).reduce((s, l) => s + l.amount, 0)
  const mtAll = all.filter(t => t.date.startsWith(month))
  const deposited = mtAll.filter(t => t.type === 'transfer' && isSav.has(t.toAccountId ?? '') && !isSav.has(t.accountId)).reduce((s, t) => s + t.amount, 0)
  const withdrawn = mtAll.filter(t => isSav.has(t.accountId) && (t.type === 'expense' || (t.type === 'transfer' && !isSav.has(t.toAccountId ?? '')))).reduce((s, t) => s + t.amount, 0)
  const sbl = spentByLine(mt)

  return (
    <div className="screen">
      <div className="top"><h1 className="title">Taka</h1><div style={{ textAlign: 'right' }}><div className="muted" style={{ fontSize: 13, fontWeight: 600 }}>{monthLabel(month)}</div>
        {sync.status !== 'off' && <div className="muted" style={{ fontSize: 11.5, display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>{sync.status === 'offline' || sync.status === 'error' ? <CloudOff size={12} /> : <Cloud size={12} />}{statusText(sync.status, sync.lastSync)}</div>}</div></div>
      {txnCount === 0 && groupCount === 0 && (
        <div className="card" style={{ padding: 18, marginBottom: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 17 }}>শুরু করুন</div>
          <p className="muted" style={{ margin: '4px 0 12px', fontSize: 14 }}>আপনার বাজেট প্ল্যান বা আগের ব্যাকআপের JSON ফাইল থাকলে এক ট্যাপে লোড করুন। না থাকলে বাজেট ট্যাবে নিজে বানান।</p>
          <ImportButton className="primary" toast={toast}><span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><FileUp size={18} /> ফাইল থেকে প্ল্যান আনুন</span></ImportButton>
          <button className="link" style={{ width: '100%', marginTop: 6 }} onClick={goBudget}>নিজে বানাব</button>
        </div>
      )}
      {(txnCount ?? 0) > 0 && sync.status === 'off' && daysSinceBackup() >= 7 && (
        <button className="card item" style={{ marginBottom: 12 }} onClick={doExport}>
          <div className="ic out"><FileUp size={17} /></div>
          <div className="grow"><div className="t1">ব্যাকআপ নিন</div><div className="t2">{daysSinceBackup() === Infinity ? 'এখনো কোনো ব্যাকআপ নেওয়া হয়নি' : `${daysSinceBackup()} দিন ধরে ব্যাকআপ নেই`}। ফোন হারালে ডেটা হারাবে। আরও ট্যাবে ক্লাউড সিঙ্ক চালু করলে আর লাগবে না।</div></div>
        </button>
      )}
      <div className="cards" ref={cardsRef} onScroll={onCardsScroll}>
        <div className="hero" role="button" tabIndex={0} onClick={() => { haptic('tap'); onAccounts() }} aria-label="অ্যাকাউন্টের বিস্তারিত">
          <div className="lab" style={{ display: 'flex', justifyContent: 'space-between' }}><span>মোট ব্যালেন্স (সেভিংস ছাড়া)</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12 }}>বিস্তারিত <ChevronRight size={14} /></span></div>
          <button className="big masked" onClick={toggle} aria-label={shown ? 'ব্যালেন্স লুকান' : 'ব্যালেন্স দেখুন'}>
            <span>{mask(total)}</span>{shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
          <div className="row">
            <div><span>এই মাসে আয়</span><b>{mask(income)}</b></div>
            <div><span>এই মাসে খরচ</span><b>{mask(spent)}</b></div>
            <div><span>আয় আসা বাকি</span><b>{mask(Math.max(0, expected - income))}</b></div>
          </div>
        </div>
        <div className="hero savings" role="button" tabIndex={0} onClick={() => { haptic('tap'); onAccounts() }} aria-label="সেভিংস">
          <div className="lab" style={{ display: 'flex', justifyContent: 'space-between' }}><span>সেভিংস</span><span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 12 }}>বিস্তারিত <ChevronRight size={14} /></span></div>
          <button className="big masked" onClick={toggle} aria-label={shown ? 'লুকান' : 'দেখুন'}>
            <span>{mask(savBal)}</span>{shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
          <div className="sbar"><i style={{ width: (planned > 0 ? Math.min(100, deposited / planned * 100) : 0) + '%' }} /></div>
          <div className="row">
            <div><span>এই মাসে জমা</span><b>{mask(deposited)}</b></div>
            <div><span>এই মাসে তোলা/খরচ</span><b>{mask(withdrawn)}</b></div>
            <div><span>এ মাসের লক্ষ্য</span><b>{mask(Math.max(0, planned))}</b></div>
          </div>
          <div className="savbtns">
            <button onClick={e => { e.stopPropagation(); haptic('tap'); onSave('in') }}><Plus size={15} /> জমা করুন</button>
            <button onClick={e => { e.stopPropagation(); haptic('tap'); onSave('out') }}><Undo2 size={15} /> তুলুন</button>
          </div>
        </div>
      </div>
      <div className="dots"><i className={card === 0 ? 'on' : ''} onClick={() => goCard(0)} /><i className={card === 1 ? 'on' : ''} onClick={() => goCard(1)} /></div>

      <div className="eyebrow"><span>বাজেট</span><button onClick={goBudget}>সব দেখুন</button></div>
      <div className="card list">
        {(pd?.groups ?? []).map(g => {
          const ls = (pd?.lines ?? []).filter(l => l.groupId === g.id)
          const alloc = ls.reduce((s, l) => s + l.amount, 0)
          const used = ls.reduce((s, l) => s + (sbl.get(l.id) ?? 0), 0)
          const pct = alloc ? Math.min(100, (used / alloc) * 100) : 0
          const left = alloc - used
          return (
            <button key={g.id} className="item" onClick={goBudget} style={{ display: 'block' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="t1">{g.name}</span>
                <span className={'amt ' + (left < 0 ? 'neg' : '')}>{left < 0 ? `${fmt(-left)} বেশি` : `${fmt(left)} বাকি`}</span>
              </div>
              <div className={'bar' + (left < 0 ? ' over' : '')}><i style={{ width: pct + '%' }} /></div>
              <div className="t2" style={{ marginTop: 6 }}>{fmt(used)} / {fmt(alloc)}</div>
            </button>
          )
        })}
        {!(pd?.groups ?? []).length && <div className="empty">এই মাসের বাজেট এখনো নেই।</div>}
      </div>

      <div className="eyebrow"><span>সাম্প্রতিক লেনদেন</span></div>
      <div className="card list">
        {recent.map(t => <TxnRow key={t.id} t={t} onClick={() => onEdit(t)} showDate hideAmount={!shown} />)}
        {!recent.length && <div className="empty">এখনো কোনো লেনদেন নেই। নিচের + চেপে প্রথম খরচটা লিখুন।</div>}
      </div>
    </div>
  )
}
