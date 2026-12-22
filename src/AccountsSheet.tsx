import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeftRight, Check, ChevronRight, Pencil, TrendingUp, X } from 'lucide-react'
import { db, todayISO, type Account } from './db'
import { balanceOf, flowsOf, groupOf, type AccountGroup } from './ledger'
import { fmt } from './lib'
import { AccIcon } from './AccIcon'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'

/** Account balances by group. In 'set' mode the starting balance of each account can be typed in. */
export default function AccountsSheet({ mode, onClose, onTransfer, onInvest, toast }: { mode: 'view' | 'set'; onClose: () => void; onTransfer: (from?: string) => void; onInvest: () => void; toast: (m: string) => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').filter(a => !a.archived).toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const [editing, setEditing] = useState(mode === 'set')
  const drag = useDragClose(onClose)
  const month = todayISO().slice(0, 7)
  const sections: [AccountGroup, string][] = [['main', 'কারেন্ট অ্যাকাউন্ট'], ['savings', 'সেভিংস'], ['investment', 'ইনভেস্টমেন্ট']]

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet tall" {...drag} role="dialog" aria-label="অ্যাকাউন্টের বিস্তারিত">
        <div className="grab" />
        <div className="sheet-head">
          <button className={'iconbtn big press' + (editing ? ' on-ic' : '')} onClick={() => { haptic('tap'); setEditing(!editing) }} aria-label={editing ? 'শেষ' : 'ব্যালেন্স ঠিক করুন'}>{editing ? <Check size={20} /> : <Pencil size={18} />}</button>
          <h3 style={{ flex: 1, textAlign: 'center' }}>{editing ? 'এখন কত আছে বসান' : 'কোন অ্যাকাউন্টে কত আছে'}</h3>
          <button className="iconbtn big press" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll">
          {editing && <p className="muted" style={{ fontSize: 13.5, margin: '0 4px 10px' }}>প্রতিটা অ্যাকাউন্টে আজ কত টাকা আছে লিখুন। এটা শুরুর ব্যালেন্স হিসেবে বসবে, এরপরের আয়-খরচ এর উপর হিসাব হবে।</p>}
          {sections.map(([g, title]) => {
            const part = accounts.filter(a => groupOf(a) === g && !(g === 'investment' && a.inv?.closed))
            if (!part.length && g !== 'investment') return null
            const sum = part.reduce((s, a) => s + balanceOf(a.id, a.opening, all), 0)
            return (
              <div key={g}>
                <div className="eyebrow" style={{ marginTop: g === 'main' ? 0 : 18 }}><span>{title}</span><span className="num">{fmt(sum)}</span></div>
                <div className="card list">
                  {g === 'investment' ? (
                    <button className="item press" onClick={() => { haptic('tap'); onInvest() }}>
                      <div className="ic"><TrendingUp size={18} /></div>
                      <div className="grow"><div className="t1">{part.length ? `${part.length}টা সক্রিয় ইনভেস্টমেন্ট` : 'এখনো কোনো ইনভেস্টমেন্ট নেই'}</div><div className="t2">ইনভেস্টমেন্ট, প্রফিট আর কিস্তি দেখুন</div></div>
                      <ChevronRight size={16} className="muted" />
                    </button>
                  ) : part.map(a => editing
                    ? <OpeningRow key={a.id} a={a} current={balanceOf(a.id, a.opening, all)} toast={toast} />
                    : <Row key={a.id} a={a} bal={balanceOf(a.id, a.opening, all)} flows={flowsOf(a.id, all, month)} onClick={() => { haptic('tap'); onTransfer(a.id) }} />)}
                </div>
              </div>
            )
          })}
          {!editing && (<>
            <button className="primary press" onClick={() => { haptic('tap'); onTransfer() }}><ArrowLeftRight size={18} style={{ verticalAlign: -3, marginRight: 6 }} />ট্রান্সফার করুন</button>
            <p className="foot" style={{ marginTop: 10 }}>কোনো অ্যাকাউন্টে ট্যাপ করলে সেখান থেকে ট্রান্সফার শুরু হবে। ✏️ চেপে ব্যালেন্স ঠিক করুন।</p>
          </>)}
          {editing && <button className="primary press" onClick={() => { haptic('success'); setEditing(false) }}><Check size={18} style={{ verticalAlign: -3, marginRight: 6 }} />শেষ</button>}
        </div>
      </div>
    </>
  )
}

function Row({ a, bal, flows, onClick }: { a: Account; bal: number; flows: { inn: number; out: number }; onClick: () => void }) {
  return (
    <button className="item press" onClick={onClick}>
      <div className="ic"><AccIcon kind={a.kind} size={18} /></div>
      <div className="grow"><div className="t1">{a.name}</div><div className="t2">এই মাসে +{fmt(flows.inn)} / −{fmt(flows.out)}</div></div>
      <div className={'amt' + (bal < 0 ? ' neg' : '')}>{fmt(bal)}</div>
    </button>
  )
}

/** Type today's balance; we store the starting balance that makes today's balance come out right. */
function OpeningRow({ a, current, toast }: { a: Account; current: number; toast: (m: string) => void }) {
  const [v, setV] = useState(String(current / 100))
  const [focus, setFocus] = useState(false)
  useEffect(() => { if (!focus) setV(String(current / 100)) }, [current, focus])
  const commit = async () => {
    setFocus(false)
    const want = Math.round((parseFloat(v.replace(/,/g, '')) || 0) * 100)
    if (want === current) return
    await db.accounts.update(a.id, { opening: a.opening + (want - current) })
    haptic('tick'); toast(`${a.name}: ${fmt(want)}`)
  }
  return (
    <div className="item">
      <div className="ic"><AccIcon kind={a.kind} size={18} /></div>
      <div className="grow"><div className="t1">{a.name}</div></div>
      <span className="muted" style={{ fontWeight: 700 }}>৳</span>
      <input className="ed money big-in" inputMode="decimal" value={v} onFocus={e => { setFocus(true); e.target.select() }} onChange={e => setV(e.target.value.replace(/[^0-9.]/g, ''))} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </div>
  )
}
