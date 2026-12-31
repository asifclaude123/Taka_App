import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarClock, HandCoins, Search, TrendingUp, Wallet, X } from 'lucide-react'
import { db, todayISO, type Txn } from './db'
import { balanceOf, groupOf, type DueBill } from './ledger'
import { dayLabel, fmt } from './lib'
import { parseQuery, search, type Doc } from './search'
import TxnRow, { NamesCtx, txnTitle } from './TxnRow'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'
import type { ItemSpec } from './ItemSheet'

export type SearchScope = 'all' | 'txns' | 'budget'
type Kind = 'all' | 'expense' | 'income' | 'transfer' | 'items'
type When = 'any' | 'month' | '30' | '365'
const KINDS: [Kind, string][] = [['all', 'সব'], ['expense', 'খরচ'], ['income', 'আয়'], ['transfer', 'ট্রান্সফার'], ['items', 'খাত, বিল, মানুষ']]
const WHENS: [When, string][] = [['any', 'সব সময়'], ['month', 'এ মাস'], ['30', '৩০ দিন'], ['365', '১ বছর']]
const RECENT = 'taka-recent-search'

interface TxnDoc extends Doc { t: Txn }
interface OtherDoc extends Doc { kind: 'line' | 'bill' | 'person' | 'inv' | 'acc'; label: string; sub: string; open?: () => void }

/** Highlight the parts of a text that the typed words match. */
function Mark({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>
  const re = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'ig')
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>
}

export default function SearchSheet({ scope, onClose, onEdit, openItem, bills, onLoans, onInvest }: {
  scope: SearchScope; onClose: () => void; onEdit: (t: Txn) => void; openItem: (s: ItemSpec) => void; bills: DueBill[]; onLoans: () => void; onInvest: () => void
}) {
  const drag = useDragClose(onClose)
  const n = useContext(NamesCtx)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<Kind>(scope === 'budget' ? 'items' : 'all')
  const [when, setWhen] = useState<When>('any')
  const [recent, setRecent] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]') } catch { return [] } })
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { const t = setTimeout(() => input.current?.focus(), 260); return () => clearTimeout(t) }, [])

  const data = useLiveQuery(async () => {
    const [txns, accounts, plans, lines] = await Promise.all([db.txns.toArray(), db.accounts.toArray(), db.plans.toArray(), db.lines.toArray()])
    return { txns, accounts, plans, lines }
  }, [])

  const today = todayISO()
  const since = when === 'month' ? today.slice(0, 7) + '-01' : when === '30' ? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10) : when === '365' ? new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10) : ''

  const txnDocs = useMemo<TxnDoc[]>(() => (data?.txns ?? []).map(t => {
    const line = n.lines.get(t.budgetLineId ?? '')
    return {
      id: t.id, t, amount: t.amount, date: t.date,
      text: [txnTitle(t, n), line ? n.groups.get(line.groupId)?.name ?? '' : '', n.accounts.get(t.accountId)?.name ?? '', n.accounts.get(t.toAccountId ?? '')?.name ?? '', t.note ?? '',
        t.type === 'expense' ? 'খরচ expense' : t.type === 'income' ? 'আয় income' : t.type === 'transfer' ? 'ট্রান্সফার transfer' : 'প্রফিট profit', t.billFor ? 'বিল bill' : ''],
    }
  }), [data, n])

  const otherDocs = useMemo<OtherDoc[]>(() => {
    if (!data) return []
    const curPlan = data.plans.filter(p => p.month <= today.slice(0, 7)).sort((a, b) => b.month.localeCompare(a.month))[0] ?? data.plans.sort((a, b) => a.month.localeCompare(b.month))[0]
    const out: OtherDoc[] = []
    for (const l of data.lines.filter(x => x.planId === curPlan?.id)) out.push({
      id: 'l' + l.id, kind: l.bill ? 'bill' : 'line', amount: l.bill?.amount ?? l.amount, label: l.name,
      sub: `${n.groups.get(l.groupId)?.name ?? ''} · বাজেট ${fmt(l.amount)}${l.bill ? ` · বিল ${l.bill.every === 'month' ? `প্রতি মাসের ${l.bill.day}` : `${l.bill.day}/${l.bill.month}`}` : ''}`,
      text: [l.name, n.groups.get(l.groupId)?.name ?? '', l.bill ? 'বিল bill subscription' : 'বাজেট budget'],
      open: () => openItem({ kind: 'line', planId: l.planId, groupId: l.groupId, line: l }),
    })
    for (const a of data.accounts.filter(x => !x.archived)) {
      const b = balanceOf(a.id, a.opening, data.txns), g = groupOf(a)
      out.push({ id: 'a' + a.id, kind: g === 'loan' ? 'person' : g === 'investment' ? 'inv' : 'acc', amount: Math.abs(b), label: a.name,
        sub: g === 'loan' ? (b > 0 ? `আপনি পাবেন ${fmt(b)}` : b < 0 ? `আপনি দেবেন ${fmt(-b)}` : 'হিসাব শোধ') : g === 'investment' ? `ইনভেস্টমেন্ট · ${fmt(b)}${a.inv?.institution ? ' · ' + a.inv.institution : ''}` : `অ্যাকাউন্ট · ${fmt(b)}`,
        text: [a.name, a.inv?.institution ?? '', g === 'loan' ? 'ধার দেনা loan' : g === 'investment' ? 'ইনভেস্টমেন্ট investment' : 'অ্যাকাউন্ট account'],
        open: g === 'loan' ? onLoans : g === 'investment' ? onInvest : undefined })
    }
    return out
  }, [data, n, today, openItem, onLoans, onInvest])

  const pq = useMemo(() => parseQuery(q), [q])
  const txnHits = useMemo(() => kind === 'items' ? [] : search(txnDocs.filter(d => (kind === 'all' || d.t.type === kind || (kind === 'income' && d.t.type === 'profit')) && (!since || d.t.date >= since)), pq).slice(0, 80), [txnDocs, pq, kind, since])
  const otherHits = useMemo(() => kind === 'all' || kind === 'items' ? search(otherDocs, pq).slice(0, 12) : [], [otherDocs, pq, kind])
  const total = txnHits.reduce((s, h) => s + (h.item.t.type === 'expense' ? h.item.t.amount : 0), 0)
  const exact = txnHits.filter(h => !h.near), near = txnHits.filter(h => h.near)

  const remember = () => { const v = q.trim(); if (!v) return; const r = [v, ...recent.filter(x => x !== v)].slice(0, 6); setRecent(r); localStorage.setItem(RECENT, JSON.stringify(r)) }
  const pick = (fn: () => void) => { remember(); haptic('tap'); fn() }
  const icon = (k: OtherDoc['kind']) => k === 'bill' ? <CalendarClock size={16} /> : k === 'person' ? <HandCoins size={16} /> : k === 'inv' ? <TrendingUp size={16} /> : k === 'acc' ? <Wallet size={16} /> : '৳'
  const empty = !pq.words.length && !pq.amount

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet tall searchsheet" {...drag} role="dialog" aria-label="সার্চ">
        <div className="grab" />
        <div className="sbar">
          <Search size={18} />
          <input ref={input} value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { remember(); (e.target as HTMLInputElement).blur() } }}
            placeholder="নাম, নোট বা টাকা… যেমন 1230, বাজার, >1000" enterKeyHint="search" inputMode="search" />
          {q ? <button className="iconbtn press" onClick={() => { setQ(''); input.current?.focus() }} aria-label="মুছুন"><X size={18} /></button>
            : <button className="iconbtn press" onClick={onClose} aria-label="বন্ধ"><X size={18} /></button>}
        </div>
        <div className="sfilters">
          <div className="chips nowrap">{KINDS.map(([k, l]) => <button key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => { haptic('tick'); setKind(k) }}>{l}</button>)}</div>
          {kind !== 'items' && <div className="chips nowrap">{WHENS.map(([k, l]) => <button key={k} className={'chip sm' + (when === k ? ' on' : '')} onClick={() => { haptic('tick'); setWhen(k) }}>{l}</button>)}</div>}
        </div>
        <div className="sheet-scroll">
          {empty && (
            <div className="shelp">
              {recent.length > 0 && (<><div className="glabel">সাম্প্রতিক</div><div className="chips">{recent.map(r => <button key={r} className="chip" onClick={() => setQ(r)}>{r}</button>)}</div></>)}
              <div className="glabel">যেভাবে খুঁজবেন</div>
              <div className="tips">
                <button onClick={() => setQ('1230')}><b>1230</b><span>ঠিক ৳1,230, তারপর কাছাকাছি অঙ্ক</span></button>
                <button onClick={() => setQ('500-2000')}><b>500-2000</b><span>এই সীমার সব লেনদেন</span></button>
                <button onClick={() => setQ('>5000')}><b>&gt;5000</b><span>৳5,000-এর বেশি</span></button>
                <button onClick={() => setQ('bajar')}><b>bajar</b><span>ইংরেজি অক্ষরে লিখলেও বাংলা নাম মেলে</span></button>
              </div>
            </div>
          )}
          {!empty && !txnHits.length && !otherHits.length && <div className="empty">কিছু পাওয়া যায়নি। বানান একটু বদলে বা কম শব্দে চেষ্টা করুন।</div>}
          {otherHits.length > 0 && (<>
            <div className="eyebrow"><span>খাত, বিল, মানুষ</span><span className="muted">{otherHits.length}</span></div>
            <div className="card list">
              {otherHits.map(h => (
                <button key={h.item.id} className="item press" onClick={() => h.item.open && pick(h.item.open)} disabled={!h.item.open}>
                  <div className="ic">{icon(h.item.kind)}</div>
                  <div className="grow"><div className="t1"><Mark text={h.item.label} words={pq.words} /></div><div className="t2">{h.item.sub}</div></div>
                </button>
              ))}
            </div>
          </>)}
          {exact.length > 0 && (<>
            <div className="eyebrow"><span>{pq.amount?.exact !== undefined ? `ঠিক ${fmt(pq.amount.exact)}` : 'লেনদেন'}</span><span className="muted">{exact.length}টা{total ? ` · খরচ ${fmt(exact.reduce((s, h) => s + (h.item.t.type === 'expense' ? h.item.t.amount : 0), 0))}` : ''}</span></div>
            <div className="card list">{exact.map(h => <div key={h.item.id} className="hit"><TxnRow t={h.item.t} showDate onClick={() => pick(() => onEdit(h.item.t))} /></div>)}</div>
          </>)}
          {near.length > 0 && (<>
            <div className="eyebrow"><span>কাছাকাছি অঙ্ক</span><span className="muted">{near.length}টা</span></div>
            <div className="card list">{near.map(h => <div key={h.item.id} className="hit near"><TxnRow t={h.item.t} showDate onClick={() => pick(() => onEdit(h.item.t))} /></div>)}</div>
          </>)}
          {!empty && txnHits.length >= 80 && <p className="foot">প্রথম ৮০টা দেখানো হলো। আরও নির্দিষ্ট করে লিখুন।</p>}
          <p className="foot" style={{ opacity: .7 }}>{bills.length ? `${bills.length}টা বিল চালু আছে · ` : ''}আজ {dayLabel(today)}</p>
        </div>
      </div>
    </>
  )
}

/** The search field shown at the top of every page; opens the search sheet. */
export function SearchBar({ onOpen, hint = 'সার্চ করুন: নাম, নোট বা টাকা' }: { onOpen: () => void; hint?: string }) {
  return (
    <button className="searchbar press" onClick={() => { haptic('tap'); onOpen() }} aria-label="সার্চ">
      <Search size={17} /><span>{hint}</span>
    </button>
  )
}
