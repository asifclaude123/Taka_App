import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { BarChart3, Bell, ChevronRight, HandCoins, Cloud, CloudOff, Eye, EyeOff, FileUp, Plus, TrendingUp, Undo2, Wallet } from 'lucide-react'
import { db, type Txn } from '../db'
import { fmt, monthLabel, spentByLine, usePlanData } from '../lib'
import { balanceOf, groupOf, nextProfitDate } from '../ledger'
import TxnRow from '../TxnRow'
import { PaceBar, paceText } from '../PaceBar'

/** Counts up from 0 when a hidden amount is revealed, then follows the value. */
function CountUp({ v }: { v: number }) {
  const [x, setX] = useState(0)
  const done = useRef(false)
  useEffect(() => {
    if (done.current || matchMedia('(prefers-reduced-motion: reduce)').matches) { done.current = true; setX(v); return }
    let raf = 0; const t0 = performance.now()
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 520); setX(Math.round(v * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); else done.current = true }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [v])
  return <>{fmt(x)}</>
}
import { daysSinceBackup, doExport, ImportButton } from '../backup'
import { useSyncState } from '../sync'
import { statusText } from '../SyncCard'
import { haptic } from '../haptics'
import { todayISO } from '../db'
import { enableReminders, pushSupported, pushWanted } from '../reminders'

interface Props {
  month: string; bMonth: string
  onEdit: (t: Txn) => void; goBudget: () => void; toast: (m: string) => void
  onAccounts: (mode?: 'view' | 'set') => void
  onSave: (dir: 'in' | 'out') => void
  onInvest: () => void
  onStats: () => void
  onLoans: () => void
}

export default function Home({ month, bMonth, onEdit, goBudget, toast, onAccounts, onSave, onInvest, onStats, onLoans }: Props) {
  const [shown, setShown] = useState(false)
  const toggle = (e: React.MouseEvent) => { e.stopPropagation(); haptic('tap'); setShown(v => !v) }
  const mask = (p: number) => shown ? fmt(p) : '৳ ••••••'
  const cardsRef = useRef<HTMLDivElement>(null)
  const [card, setCard] = useState(0)
  const onCardsScroll = () => { const el = cardsRef.current; if (!el) return; const i = Math.round(el.scrollLeft / (el.clientWidth || 1)); if (i !== card) { setCard(i); haptic('tick') } }
  const goCard = (i: number) => { const el = cardsRef.current; if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' }) }

  const txnCount = useLiveQuery(() => db.txns.count(), [])
  const groupCount = useLiveQuery(() => db.groups.count(), [])
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const recent = useLiveQuery(() => db.txns.orderBy('date').reverse().limit(8).toArray(), []) ?? []
  const pd = usePlanData(month)   // this month's money in and out
  const bpd = usePlanData(bMonth) // the budget being followed (January 2027 until it starts)
  const sync = useSyncState()
  const today = todayISO()

  const bal = (id: string, opening: number) => balanceOf(id, opening, all)
  const inGroup = (g: 'main' | 'savings' | 'investment' | 'loan') => accounts.filter(a => groupOf(a) === g)
  const ids = (g: 'main' | 'savings' | 'investment') => new Set(inGroup(g).map(a => a.id))
  const sav = ids('savings'), inv = ids('investment')
  const total = inGroup('main').reduce((s, a) => s + bal(a.id, a.opening), 0)
  const savBal = inGroup('savings').reduce((s, a) => s + bal(a.id, a.opening), 0)
  const invAccs = inGroup('investment').filter(a => !a.archived)
  const invBal = inGroup('investment').reduce((s, a) => s + bal(a.id, a.opening), 0)

  const mt = pd?.monthTxns ?? []
  const income = mt.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const spent = mt.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const expected = (bpd?.incomes ?? []).reduce((s, i) => s + i.expected, 0)
  const planned = expected - (bpd?.lines ?? []).reduce((s, l) => s + l.amount, 0)
  const deposited = mt.filter(t => (t.type === 'transfer' || t.type === 'profit') && sav.has(t.toAccountId ?? '') && !sav.has(t.accountId)).reduce((s, t) => s + t.amount, 0)
  const withdrawn = mt.filter(t => sav.has(t.accountId) && (t.type === 'expense' || (t.type === 'transfer' && !sav.has(t.toAccountId ?? '')))).reduce((s, t) => s + t.amount, 0)
  const profitAll = all.filter(t => t.type === 'profit' && inv.has(t.accountId)).reduce((s, t) => s + t.amount, 0)
  const profitMonth = mt.filter(t => t.type === 'profit' && inv.has(t.accountId)).reduce((s, t) => s + t.amount, 0)
  const nextProfit = invAccs.map(a => a.inv && nextProfitDate(a.inv, today)).filter(Boolean).sort()[0] as string | undefined
  const sbl = spentByLine(bpd?.monthTxns ?? [])
  const loans = inGroup('loan').filter(a => !a.archived).map(a => bal(a.id, a.opening))
  const owedToMe = loans.reduce((s, b) => s + Math.max(0, b), 0)
  const iOwe = loans.reduce((s, b) => s + Math.max(0, -b), 0)
  const todaySpent = all.filter(t => t.type === 'expense' && t.date === today).reduce((s, t) => s + t.amount, 0)
  const nothingYet = txnCount === 0 && accounts.every(a => a.opening === 0)
  const [askRem, setAskRem] = useState(() => pushSupported() && !pushWanted() && localStorage.getItem('taka-push') !== 'off')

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
      {nothingYet && (groupCount ?? 0) > 0 && (
        <button className="card item press" style={{ marginBottom: 12 }} onClick={() => { haptic('tap'); onAccounts('set') }}>
          <div className="ic"><Wallet size={18} /></div>
          <div className="grow"><div className="t1">আপনার কাছে এখন কত আছে?</div><div className="t2">Cash, Bank, bKash, Savings-এর বর্তমান টাকা বসিয়ে শুরু করুন</div></div>
          <ChevronRight size={18} className="muted" />
        </button>
      )}
      {askRem && (
        <div className="card item" style={{ marginBottom: 12 }}>
          <div className="ic"><Bell size={18} /></div>
          <div className="grow"><div className="t1">দৈনিক রিমাইন্ডার চালু করুন</div><div className="t2">দিনে ৬ বার মনে করিয়ে দেবে যেন এন্ট্রি বাদ না যায়</div></div>
          <button className="pill press" onClick={async () => { haptic('tap'); const err = await enableReminders(); if (err) toast(err); else { haptic('success'); toast('রিমাইন্ডার চালু: দিনে ৬ বার') } setAskRem(false) }}>চালু</button>
        </div>
      )}
      {(txnCount ?? 0) > 0 && sync.status === 'off' && daysSinceBackup() >= 7 && (
        <button className="card item press" style={{ marginBottom: 12 }} onClick={doExport}>
          <div className="ic out"><FileUp size={17} /></div>
          <div className="grow"><div className="t1">ব্যাকআপ নিন</div><div className="t2">{daysSinceBackup() === Infinity ? 'এখনো কোনো ব্যাকআপ নেওয়া হয়নি' : `${daysSinceBackup()} দিন ধরে ব্যাকআপ নেই`}। আরও ট্যাবে ক্লাউড সিঙ্ক চালু করলে আর লাগবে না।</div></div>
        </button>
      )}

      <div className="cards" ref={cardsRef} onScroll={onCardsScroll}>
        <div className="hero press-card" role="button" tabIndex={0} onClick={() => { haptic('tap'); onAccounts() }} aria-label="অ্যাকাউন্টের বিস্তারিত">
          <div className="lab hrow"><span>কারেন্ট ব্যালেন্স</span><span className="hlink">বিস্তারিত <ChevronRight size={14} /></span></div>
          <button className="big masked" onClick={toggle} aria-label={shown ? 'ব্যালেন্স লুকান' : 'ব্যালেন্স দেখুন'}>
            <span>{shown ? <CountUp v={total} /> : mask(total)}</span>{shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
          <div className="row">
            <div><span>এই মাসে আয়</span><b>{mask(income)}</b></div>
            <div><span>এই মাসে খরচ</span><b>{mask(spent)}</b></div>
            <div><span>আয় আসা বাকি</span><b>{mask(Math.max(0, expected - income))}</b></div>
          </div>
        </div>

        <div className="hero savings press-card" role="button" tabIndex={0} onClick={() => { haptic('tap'); onAccounts() }} aria-label="সেভিংস">
          <div className="lab hrow"><span>সেভিংস</span><span className="hlink">বিস্তারিত <ChevronRight size={14} /></span></div>
          <button className="big masked" onClick={toggle} aria-label={shown ? 'লুকান' : 'দেখুন'}>
            <span>{shown ? <CountUp v={savBal} /> : mask(savBal)}</span>{shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
          <div className="row">
            <div><span>এই মাসে জমা</span><b>{mask(deposited)}</b></div>
            <div><span>এই মাসে তোলা/খরচ</span><b>{mask(withdrawn)}</b></div>
            <div><span>এ মাসের লক্ষ্য</span><b>{mask(Math.max(0, planned))}</b></div>
          </div>
          <div className="savbtns">
            <button className="press" onClick={e => { e.stopPropagation(); haptic('tap'); onSave('in') }}><Plus size={15} /> জমা করুন</button>
            <button className="press" onClick={e => { e.stopPropagation(); haptic('tap'); onSave('out') }}><Undo2 size={15} /> তুলুন</button>
          </div>
        </div>

        <div className="hero invest press-card" role="button" tabIndex={0} onClick={() => { haptic('tap'); onInvest() }} aria-label="ইনভেস্টমেন্ট">
          <div className="lab hrow"><span>ইনভেস্টমেন্ট</span><span className="hlink">সব দেখুন <ChevronRight size={14} /></span></div>
          <button className="big masked" onClick={toggle} aria-label={shown ? 'লুকান' : 'দেখুন'}>
            <span>{shown ? <CountUp v={invBal} /> : mask(invBal)}</span>{shown ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
          <div className="row">
            <div><span>মোট প্রফিট</span><b>{mask(profitAll)}</b></div>
            <div><span>এই মাসে প্রফিট</span><b>{mask(profitMonth)}</b></div>
            <div><span>সক্রিয়</span><b>{invAccs.filter(a => !a.inv?.closed).length}টা</b></div>
          </div>
          <div className="invnext"><TrendingUp size={14} /> {nextProfit ? `পরের প্রফিট ${new Date(nextProfit + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : invAccs.length ? 'পরের প্রফিটের তারিখ নেই' : 'এখনো কোনো ইনভেস্টমেন্ট নেই, ট্যাপ করে যোগ করুন'}</div>
        </div>
      </div>
      <div className="dots">{[0, 1, 2].map(i => <i key={i} className={card === i ? 'on' : ''} onClick={() => goCard(i)} />)}</div>

      <div className="tiles">
        <button className="tile press" onClick={() => { haptic('tap'); onStats() }}>
          <span className="ti"><BarChart3 size={18} /></span>
          <b>হিসাব</b>
          <span className="ts">আজ খরচ {mask(todaySpent)}</span>
        </button>
        <button className="tile press" onClick={() => { haptic('tap'); onLoans() }}>
          <span className="ti loan"><HandCoins size={18} /></span>
          <b>ধার-দেনা</b>
          <span className="ts">{owedToMe || iOwe ? <>পাবেন {mask(owedToMe)}{iOwe ? <> · দেবেন {mask(iOwe)}</> : null}</> : 'কেউ ধার নেয়নি'}</span>
        </button>
      </div>

      <div className="eyebrow"><span>বাজেট{bMonth !== month ? ` · ${monthLabel(bMonth)} থেকে` : ''}</span><button onClick={goBudget}>সব দেখুন</button></div>
      <div className="card list">
        {(bpd?.groups ?? []).map(g => {
          const ls = (bpd?.lines ?? []).filter(l => l.groupId === g.id)
          const alloc = ls.reduce((s, l) => s + l.amount, 0)
          const used = ls.reduce((s, l) => s + (sbl.get(l.id) ?? 0), 0)
          const left = alloc - used
          return (
            <button key={g.id} className="item press" onClick={goBudget} style={{ display: 'block' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span className="t1">{g.name}</span>
                <span className={'amt ' + (left < 0 ? 'neg' : '')}>{left < 0 ? `${fmt(-left)} বেশি` : `${fmt(left)} বাকি`}</span>
              </div>
              <PaceBar alloc={alloc} used={used} month={bMonth} />
              <div className="t2" style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', gap: 8 }}><span>{fmt(used)} / {fmt(alloc)}</span><span>{paceText(alloc, used, bMonth)}</span></div>
            </button>
          )
        })}
        {!(bpd?.groups ?? []).length && <div className="empty">এই মাসের বাজেট এখনো নেই।</div>}
      </div>

      <div className="eyebrow"><span>সাম্প্রতিক লেনদেন</span></div>
      <div className="card list">
        {recent.map(t => <TxnRow key={t.id} t={t} onClick={() => onEdit(t)} showDate hideAmount={!shown} />)}
        {!recent.length && <div className="empty">এখনো কোনো লেনদেন নেই। নিচের + চেপে প্রথম খরচটা লিখুন।</div>}
      </div>
    </div>
  )
}
