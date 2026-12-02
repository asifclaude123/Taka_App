import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Delete } from 'lucide-react'
import { db, ensurePlan, monthOf, todayISO, uid, type Txn, type TxnType } from './db'
import { usePlanData } from './lib'

interface Props { editing?: Txn; onClose: () => void; onSaved: (msg: string, undo?: () => void) => void }

export default function AddSheet({ editing, onClose, onSaved }: Props) {
  const [type, setType] = useState<TxnType>(editing?.type ?? 'expense')
  const [amount, setAmount] = useState(editing ? String(editing.amount / 100) : '')
  const [date, setDate] = useState(editing?.date ?? todayISO())
  const [lineId, setLineId] = useState<string | undefined>(editing?.budgetLineId)
  const [incomeId, setIncomeId] = useState<string | undefined>(editing?.incomeSourceId)
  const [accountId, setAccountId] = useState<string | undefined>(editing?.accountId)
  const [toAccountId, setToAccountId] = useState<string | undefined>(editing?.toAccountId)
  const [originId, setOriginId] = useState<string | undefined>(editing?.originId)
  const [note, setNote] = useState(editing?.note ?? '')
  const [more, setMore] = useState(!!editing)

  const month = monthOf(date)
  useEffect(() => { ensurePlan(month) }, [month])
  const pd = usePlanData(month)
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').filter(a => !a.archived).toArray(), []) ?? []
  const origins = useLiveQuery(() => db.origins.orderBy('order').toArray(), []) ?? []
  const lastAcc = useLiveQuery(async () => (await db.txns.orderBy('date').last())?.accountId, [])

  useEffect(() => { if (!accountId && accounts.length) setAccountId(lastAcc ?? accounts[0].id) }, [accounts, lastAcc, accountId])

  const groups = pd?.groups ?? []
  const lines = pd?.lines ?? []
  const incomes = pd?.incomes ?? []
  const paisa = Math.round((parseFloat(amount) || 0) * 100)

  const canSave = paisa > 0 && !!accountId && (type !== 'transfer' || (!!toAccountId && toAccountId !== accountId))

  const press = (k: string) => {
    if (k === 'del') return setAmount(a => a.slice(0, -1))
    if (k === '.' && amount.includes('.')) return
    if (amount.includes('.') && amount.split('.')[1].length >= 2) return
    if (amount.replace('.', '').length >= 9) return
    setAmount(a => (a === '0' && k !== '.' ? k : a + k))
  }

  const save = async () => {
    if (!canSave) return
    const now = Date.now()
    const t: Txn = {
      id: editing?.id ?? uid(), type, amount: paisa, accountId: accountId!, date, note: note.trim() || undefined,
      budgetLineId: type === 'expense' ? lineId : undefined,
      incomeSourceId: type === 'income' ? incomeId : undefined,
      toAccountId: type === 'transfer' ? toAccountId : undefined,
      originId: type === 'expense' ? originId : undefined,
      createdAt: editing?.createdAt ?? now, updatedAt: now,
    }
    const before = editing
    await db.txns.put(t)
    onSaved(editing ? 'আপডেট হয়েছে' : 'সেভ হয়েছে', async () => { if (before) await db.txns.put(before); else await db.txns.delete(t.id) })
    onClose()
  }

  const remove = async () => {
    if (!editing) return
    const before = editing
    await db.txns.delete(editing.id)
    onSaved('ডিলিট হয়েছে', async () => { await db.txns.put(before) })
    onClose()
  }

  // Quick pick: when a line is tapped with amount filled and not in "more" mode, save immediately (3-tap flow)
  const pickLine = (id: string) => { setLineId(id === lineId ? undefined : id) }

  const display = useMemo(() => {
    if (!amount) return '৳0'
    const [i, d] = amount.split('.')
    return '৳' + new Intl.NumberFormat('en-IN').format(Number(i || 0)) + (d !== undefined ? '.' + d : '')
  }, [amount])

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label="লেনদেন যোগ করুন">
        <div className="grab" />
        <div className="sheet-head">
          <button className="link" onClick={onClose}>বাতিল</button>
          <h3>{editing ? 'এডিট' : 'নতুন লেনদেন'}</h3>
          <button className="link" onClick={save} disabled={!canSave} style={{ opacity: canSave ? 1 : .35 }}>সেভ</button>
        </div>
        <div className="seg">
          {(['expense', 'income', 'transfer'] as TxnType[]).map(k => (
            <button key={k} className={type === k ? 'on' : ''} onClick={() => setType(k)}>{k === 'expense' ? 'খরচ' : k === 'income' ? 'আয়' : 'ট্রান্সফার'}</button>
          ))}
        </div>
        <div className={'amount-display ' + (type === 'expense' ? 'out' : type === 'income' ? 'in' : '')}>{display}</div>
        <div className="sheet-mid">

        {type === 'expense' && (
          <div>
            {groups.map(g => (
              <div key={g.id}>
                <div className="glabel">{g.name}</div>
                <div className="chips">
                  {lines.filter(l => l.groupId === g.id).map(l => (
                    <button key={l.id} className={'chip' + (lineId === l.id ? ' on' : '')} onClick={() => pickLine(l.id)}>{l.name}</button>
                  ))}
                </div>
              </div>
            ))}
            <div className="glabel">বাজেটের বাইরে</div>
            <div className="chips"><button className={'chip' + (!lineId ? ' on' : '')} onClick={() => setLineId(undefined)}>Unplanned</button></div>
          </div>
        )}
        {type === 'income' && (
          <div>
            <div className="glabel">আয়ের উৎস</div>
            <div className="chips">
              {incomes.map(i => <button key={i.id} className={'chip' + (incomeId === i.id ? ' on' : '')} onClick={() => setIncomeId(incomeId === i.id ? undefined : i.id)}>{i.name}</button>)}
              <button className={'chip' + (!incomeId ? ' on' : '')} onClick={() => setIncomeId(undefined)}>অন্যান্য</button>
            </div>
          </div>
        )}

        <div className="glabel">{type === 'transfer' ? 'যেখান থেকে' : 'অ্যাকাউন্ট'}</div>
        <div className="chips">
          {accounts.map(a => <button key={a.id} className={'chip' + (accountId === a.id ? ' on' : '')} onClick={() => setAccountId(a.id)}>{a.name}</button>)}
        </div>
        {type === 'transfer' && (<>
          <div className="glabel">যেখানে</div>
          <div className="chips">
            {accounts.filter(a => a.id !== accountId).map(a => <button key={a.id} className={'chip' + (toAccountId === a.id ? ' on' : '')} onClick={() => setToAccountId(a.id)}>{a.name}</button>)}
          </div>
        </>)}

        {!more && <button className="link" style={{ marginTop: 8 }} onClick={() => setMore(true)}>+ তারিখ, নোট, উৎস</button>}
        {more && (
          <div className="card list" style={{ marginTop: 12 }}>
            <div className="field"><label>তারিখ</label><input type="date" value={date} onChange={e => setDate(e.target.value || todayISO())} /></div>
            <div className="field"><label>নোট</label><input value={note} placeholder="ঐচ্ছিক" onChange={e => setNote(e.target.value)} /></div>
            {type === 'expense' && (
              <div className="field"><label>Origin</label>
                <select value={originId ?? ''} onChange={e => setOriginId(e.target.value || undefined)}>
                  <option value="">কিছু না</option>
                  {origins.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </div>
            )}
          </div>
        )}

        </div>
        <div className="sheet-bottom">
        <div className="pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map(k => (
            <button key={k} onClick={() => press(k)} aria-label={k === 'del' ? 'মুছুন' : k}>{k === 'del' ? <Delete size={22} /> : k}</button>
          ))}
        </div>
        <button className="primary" disabled={!canSave} onClick={save}>সেভ করুন</button>
        {editing && <button className="danger" onClick={remove}>ডিলিট</button>}
        </div>
      </div>
    </>
  )
}
