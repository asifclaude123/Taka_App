import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeftRight, X } from 'lucide-react'
import { db, monthOf, todayISO } from './db'
import { balanceOf, fmt } from './lib'
import { AccIcon } from './AccIcon'
import { haptic } from './haptics'

export default function AccountsSheet({ onClose, onTransfer }: { onClose: () => void; onTransfer: (from?: string) => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').filter(a => !a.archived).toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const month = monthOf(todayISO())
  const rows = accounts.map(a => {
    const mt = all.filter(t => t.date.startsWith(month))
    const inn = mt.filter(t => (t.type === 'income' && t.accountId === a.id) || (t.type === 'transfer' && t.toAccountId === a.id)).reduce((s, t) => s + t.amount, 0)
    const out = mt.filter(t => (t.type !== 'income' && t.accountId === a.id)).reduce((s, t) => s + t.amount, 0)
    return { a, bal: balanceOf(a.id, a.opening, all), inn, out }
  })
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" style={{ height: 'auto', maxHeight: '88dvh' }} role="dialog" aria-label="অ্যাকাউন্টের বিস্তারিত">
        <div className="grab" />
        <div className="sheet-head">
          <h3>কোন অ্যাকাউন্টে কত আছে</h3>
          <button className="iconbtn big" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div style={{ overflowY: 'auto' }}>
          {([['main', 'মূল অ্যাকাউন্ট'], ['sav', 'সেভিংস']] as const).map(([k, title]) => {
            const part = rows.filter(r => (r.a.kind === 'savings') === (k === 'sav'))
            if (!part.length) return null
            return (
              <div key={k}>
                <div className="eyebrow" style={{ marginTop: k === 'main' ? 0 : 18 }}><span>{title}</span><span className="num">{fmt(part.reduce((s, r) => s + r.bal, 0))}</span></div>
                <div className="card list">
                  {part.map(({ a, bal, inn, out }) => (
                    <button key={a.id} className="item" onClick={() => { haptic('tap'); onTransfer(a.id) }}>
                      <div className="ic"><AccIcon kind={a.kind} size={18} /></div>
                      <div className="grow"><div className="t1">{a.name}</div><div className="t2">এই মাসে +{fmt(inn)} / −{fmt(out)}</div></div>
                      <div className={'amt' + (bal < 0 ? ' neg' : '')}>{fmt(bal)}</div>
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          <button className="primary" onClick={() => { haptic('tap'); onTransfer() }}><ArrowLeftRight size={18} style={{ verticalAlign: -3, marginRight: 6 }} />ট্রান্সফার করুন</button>
          <p className="foot" style={{ marginTop: 10 }}>কোনো অ্যাকাউন্টে ট্যাপ করলে সেখান থেকে ট্রান্সফার শুরু হবে।</p>
        </div>
      </div>
    </>
  )
}
