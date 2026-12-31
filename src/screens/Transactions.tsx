import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { SearchBar } from '../SearchSheet'
import { shiftMonth, type Txn } from '../db'
import { dayLabel, fmt, monthLabel, usePlanData } from '../lib'
import TxnRow from '../TxnRow'

export default function Transactions({ month, setMonth, onEdit, onSearch }: { month: string; setMonth: (m: string) => void; onEdit: (t: Txn) => void; onSearch: () => void }) {
  const pd = usePlanData(month)
  const [kind, setKind] = useState<'all' | 'expense' | 'income'>('all')

  const list = useMemo(() => {
    return (pd?.monthTxns ?? [])
      .filter(t => kind === 'all' || t.type === kind)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
  }, [pd, kind])

  const days = useMemo(() => {
    const m = new Map<string, Txn[]>()
    for (const t of list) m.set(t.date, [...(m.get(t.date) ?? []), t])
    return [...m.entries()]
  }, [list])

  const spent = list.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
  const income = list.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0)

  return (
    <div className="screen">
      <div className="top"><h1 className="title">লেনদেন</h1></div>
      <SearchBar onOpen={onSearch} hint="সব লেনদেনে খুঁজুন: 1230, বাজার, bkash" />
      <div className="monthbar">
        <button className="iconbtn" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="আগের মাস"><ChevronLeft size={20} /></button>
        <b>{monthLabel(month)}</b>
        <button className="iconbtn" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="পরের মাস"><ChevronRight size={20} /></button>
      </div>
      <div className="seg" style={{ marginBottom: 10 }}>
        {(['all', 'expense', 'income'] as const).map(k => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{k === 'all' ? 'সব' : k === 'expense' ? 'খরচ' : 'আয়'}</button>)}
      </div>
      <div className="stat3" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div><span>আয়</span><b style={{ color: 'var(--green)' }}>{fmt(income)}</b></div>
        <div><span>খরচ</span><b>{fmt(spent)}</b></div>
      </div>
      {days.map(([d, ts]) => {
        const dayOut = ts.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0)
        return (
          <div key={d}>
            <div className="dayhead"><span>{dayLabel(d)}</span>{dayOut > 0 && <span className="num">−{fmt(dayOut)}</span>}</div>
            <div className="card list">{ts.map(t => <TxnRow key={t.id} t={t} onClick={() => onEdit(t)} />)}</div>
          </div>
        )
      })}
      {!days.length && <div className="card empty" style={{ marginTop: 12 }}>এই মাসে কোনো লেনদেন নেই।</div>}
    </div>
  )
}
