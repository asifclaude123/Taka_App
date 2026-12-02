import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Txn } from '../db'
import { balanceOf, fmt, monthLabel, spentByLine, usePlanData } from '../lib'
import TxnRow from '../TxnRow'

export default function Home({ month, onEdit, goBudget }: { month: string; onEdit: (t: Txn) => void; goBudget: () => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const recent = useLiveQuery(() => db.txns.orderBy('date').reverse().limit(8).toArray(), []) ?? []
  const pd = usePlanData(month)

  const total = accounts.reduce((s, a) => s + balanceOf(a.id, a.opening, all), 0)
  const mt = pd?.monthTxns ?? []
  const income = mt.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0)
  const spent = mt.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const planned = (pd?.incomes ?? []).reduce((s, i) => s + i.expected, 0) - (pd?.lines ?? []).reduce((s, l) => s + l.amount, 0)
  const sbl = spentByLine(mt)

  return (
    <div className="screen">
      <div className="top"><h1 className="title">Taka</h1><span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>{monthLabel(month)}</span></div>
      <div className="hero">
        <div className="lab">মোট ব্যালেন্স</div>
        <div className="big">{fmt(total)}</div>
        <div className="row">
          <div><span>এই মাসে আয়</span><b>{fmt(income)}</b></div>
          <div><span>এই মাসে খরচ</span><b>{fmt(spent)}</b></div>
          <div><span>প্ল্যান সেভিংস</span><b>{fmt(planned)}</b></div>
        </div>
      </div>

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
        {recent.map(t => <TxnRow key={t.id} t={t} onClick={() => onEdit(t)} showDate />)}
        {!recent.length && <div className="empty">এখনো কোনো লেনদেন নেই। নিচের + চেপে প্রথম খরচটা লিখুন।</div>}
      </div>
    </div>
  )
}
