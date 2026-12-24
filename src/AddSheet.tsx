import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDown, ArrowUpDown, CalendarDays, Check, Delete, Trash2, X } from 'lucide-react'
import { BUDGET_START } from './ledger'
import { evaluate, hasOp, OPS, pressKey } from './calc'
import { db, ensurePlan, monthOf, todayISO, uid, type Txn, type TxnType } from './db'
import { balanceOf, dayLabel, fmt, usePlanData } from './lib'
import { AccIcon } from './AccIcon'
import { groupOf } from './ledger'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'
import { askDelete } from './confirm'

interface Props { editing?: Txn; initialType?: TxnType; initialFrom?: string; initialTo?: string; onClose: () => void; onSaved: (msg: string, undo?: () => void) => void }

export default function AddSheet({ editing, initialType, initialFrom, initialTo, onClose, onSaved }: Props) {
  const [type, setType] = useState<TxnType>(editing?.type ?? initialType ?? 'expense')
  const [amount, setAmount] = useState(editing ? String(editing.amount / 100) : '')
  const [date, setDate] = useState(editing?.date ?? todayISO())
  const [lineId, setLineId] = useState<string | undefined>(editing?.budgetLineId)
  const [incomeId, setIncomeId] = useState<string | undefined>(editing?.incomeSourceId)
  const [fromId, setFromId] = useState<string | undefined>(editing?.type === 'transfer' ? editing.accountId : initialFrom === 'savings' ? undefined : initialFrom)
  const [toId, setToId] = useState<string | undefined>(editing?.toAccountId ?? (initialTo === 'savings' ? undefined : initialTo))
  const [note, setNote] = useState(editing?.note ?? '')
  const [picked, setPicked] = useState(!!editing) // a category was chosen, so the note box shows
  const [askAccount, setAskAccount] = useState(false)
  const dateRef = useRef<HTMLInputElement>(null)
  const drag = useDragClose(onClose)

  const month = monthOf(date)
  // Before the budget starts (January 2027) the categories come from the first budget month, so every
  // expense can still be given its category. Budgets count only their own month's spending, so these
  // entries are not taken off January's budget.
  const early = month < BUDGET_START
  const catMonth = early ? BUDGET_START : month
  useEffect(() => { ensurePlan(catMonth) }, [catMonth])
  const pd = usePlanData(catMonth)
  // closed investments take no new money; everything else can be picked
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').filter(a => (!a.archived || a.id === editing?.accountId || a.id === editing?.toAccountId) && !(a.kind === 'investment' && a.inv?.closed) && (a.kind !== 'loan' || a.id === editing?.accountId || a.id === editing?.toAccountId)).toArray(), [editing]) ?? []
  const isProfit = type === 'profit'
  const allTxns = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const lastAcc = useMemo(() => [...allTxns].sort((a, b) => b.createdAt - a.createdAt).find(t => t.type === type)?.accountId, [allTxns, type])

  // Transfer defaults. 'savings' asks for the savings account; otherwise start from a main account.
  const savingsAcc = accounts.find(a => a.kind === 'savings')
  const mainAccs = accounts.filter(a => a.kind !== 'savings')
  useEffect(() => {
    if (type !== 'transfer' || !accounts.length || fromId) return
    setFromId(initialFrom === 'savings' ? savingsAcc?.id : (mainAccs[0] ?? accounts[0]).id)
  }, [type, accounts, fromId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (type !== 'transfer' || !fromId || (toId && toId !== fromId)) return
    if (initialTo === 'savings' && savingsAcc && savingsAcc.id !== fromId) return setToId(savingsAcc.id)
    setToId((mainAccs.find(a => a.id !== fromId) ?? accounts.find(a => a.id !== fromId))?.id)
  }, [type, fromId, toId, accounts]) // eslint-disable-line react-hooks/exhaustive-deps

  const groups = pd?.groups ?? []
  const lines = pd?.lines ?? []
  const incomes = pd?.incomes ?? []
  // the amount can be a sum like 20+35+120 (calc.ts); what is saved is its result
  const paisa = evaluate(amount) ?? 0
  const canSave = paisa > 0 && (type === 'profit' ? !!toId : type !== 'transfer' || (!!fromId && !!toId && fromId !== toId))

  const press = (k: string) => {
    haptic('tick')
    setAmount(a => pressKey(a, k))
  }

  const commit = async (accountId: string) => {
    const now = Date.now()
    const t: Txn = {
      id: editing?.id ?? uid(), type, amount: paisa, date, note: note.trim() || undefined,
      accountId: type === 'transfer' ? fromId! : type === 'profit' ? editing!.accountId : accountId,
      toAccountId: type === 'transfer' || type === 'profit' ? toId : undefined,
      budgetLineId: type === 'expense' ? lineId : undefined,
      incomeSourceId: type === 'income' ? incomeId : undefined,
      createdAt: editing?.createdAt ?? now, updatedAt: now,
    }
    const before = editing
    await db.txns.put(t)
    haptic('success')
    const acc = accounts.find(a => a.id === t.accountId)?.name ?? ''
    const msg = type === 'profit' ? `${fmt(paisa)} প্রফিট` : type === 'transfer' ? `${fmt(paisa)} ট্রান্সফার হলো` : type === 'expense' ? `${fmt(paisa)} খরচ, ${acc} থেকে` : `${fmt(paisa)} আয়, ${acc}-এ`
    onSaved(editing ? 'আপডেট হয়েছে' : msg, async () => { if (before) await db.txns.put(before); else await db.txns.delete(t.id) })
    onClose()
  }

  const save = () => {
    if (!canSave) return
    if (type === 'transfer' || type === 'profit') return commit(fromId ?? '')
    haptic('tap')
    setAskAccount(true)
  }

  const remove = async () => {
    if (!editing) return
    if (!(await askDelete(`${fmt(editing.amount)} এর এই লেনদেনটা মুছে যাবে।`))) return
    const before = editing
    await db.txns.delete(editing.id)
    onSaved('ডিলিট হয়েছে', async () => { await db.txns.put(before) })
    onClose()
  }

  const pickCat = (set: () => void) => { haptic('tick'); set(); setPicked(true) }
  const swap = () => { haptic('tap'); const f = fromId; setFromId(toId); setToId(f) }

  const display = useMemo(() => {
    if (!amount) return '৳0'
    if (hasOp(amount)) { const v = evaluate(amount); return v === null ? '—' : fmt(v) }
    const [i, d] = amount.split('.')
    return '৳' + new Intl.NumberFormat('en-IN').format(Number(i || 0)) + (d !== undefined ? '.' + d : '')
  }, [amount])
  const exprText = hasOp(amount) ? (amount.length > 26 ? '…' + amount.slice(-26) : amount).replace(/([+−×÷])/g, ' $1 ') : ''

  const catName = type === 'expense' ? (lineId ? lines.find(l => l.id === lineId)?.name : 'Unplanned') : type === 'income' ? (incomeId ? incomes.find(i => i.id === incomeId)?.name : 'অন্যান্য আয়') : ''
  const notePlaceholder = type === 'transfer' ? 'নোট (ঐচ্ছিক), যেমন: মাসের খরচের জন্য' : `${catName} নিয়ে নোট (ঐচ্ছিক)${type === 'expense' ? ', যেমন: খালুর জন্য পাঞ্জাবি' : ''}`

  const AccRow = ({ value, onPick, exclude }: { value?: string; onPick: (id: string) => void; exclude?: string }) => (
    <div className="accgrid">
      {accounts.filter(a => a.id !== exclude).map(a => (
        <button key={a.id} className={'acc' + (value === a.id ? ' on' : '')} onClick={() => { haptic('tick'); onPick(a.id) }}>
          <AccIcon kind={a.kind} size={16} /><span>{a.name}</span>
        </button>
      ))}
    </div>
  )

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" {...drag} role="dialog" aria-label="লেনদেন">
        <div className="grab" />
        <div className="sheet-head">
          <button className="iconbtn big" onClick={onClose} aria-label="বাতিল"><X size={22} /></button>
          {isProfit ? <h3 style={{ flex: 1, textAlign: 'center' }}>প্রফিট এডিট</h3> : <div className="seg" style={{ flex: 1, margin: '0 8px' }}>
            {(['expense', 'income', 'transfer'] as TxnType[]).map(k => (
              <button key={k} className={type === k ? 'on' : ''} onClick={() => { haptic('tick'); setType(k); setPicked(!!editing) }}>{k === 'expense' ? 'খরচ' : k === 'income' ? 'আয়' : 'ট্রান্সফার'}</button>
            ))}
          </div>}
          {editing ? <button className="iconbtn big danger-ic" onClick={remove} aria-label="ডিলিট"><Trash2 size={20} /></button> : <span style={{ width: 40 }} />}
        </div>

        <div className="sheet-mid">
          {early && type !== 'transfer' && groups.length > 0 && <p className="muted" style={{ fontSize: 12.5, margin: '0 2px 8px' }}>খাত জানুয়ারির বাজেটের। বাজেট থেকে টাকা কাটা শুরু হবে ১ জানুয়ারি থেকে।</p>}
          {type === 'expense' && groups.map(g => (
            <div key={g.id}>
              <div className="glabel">{g.name}</div>
              <div className="chips">
                {lines.filter(l => l.groupId === g.id).map(l => (
                  <button key={l.id} className={'chip' + (lineId === l.id && picked ? ' on' : '')} onClick={() => pickCat(() => setLineId(l.id))}>{l.name}</button>
                ))}
              </div>
            </div>
          ))}
          {type === 'expense' && (<>
            <div className="glabel">বাজেটের বাইরে</div>
            <div className="chips"><button className={'chip' + (!lineId && picked ? ' on' : '')} onClick={() => pickCat(() => setLineId(undefined))}>Unplanned</button></div>
          </>)}
          {type === 'income' && (<>
            <div className="glabel">আয়ের উৎস</div>
            <div className="chips">
              {incomes.map(i => <button key={i.id} className={'chip' + (incomeId === i.id && picked ? ' on' : '')} onClick={() => pickCat(() => setIncomeId(i.id))}>{i.name}</button>)}
              <button className={'chip' + (!incomeId && picked ? ' on' : '')} onClick={() => pickCat(() => setIncomeId(undefined))}>অন্যান্য</button>
            </div>
          </>)}
          {type === 'transfer' && (
            <div className="xfer">
              <div className="glabel">যেখান থেকে</div>
              <AccRow value={fromId} onPick={setFromId} />
              <div style={{ display: 'flex', justifyContent: 'center', margin: '6px 0' }}>
                <button className="iconbtn big" onClick={swap} aria-label="উল্টে দিন"><ArrowUpDown size={20} /></button>
              </div>
              <div className="glabel" style={{ marginTop: 0 }}>যেখানে</div>
              <AccRow value={toId} onPick={setToId} exclude={fromId} />
            </div>
          )}
          {isProfit && editing && (
            <div className="xfer">
              <div className="glabel">প্রফিট কোথায় গেল</div>
              <div className="accgrid">
                {accounts.filter(a => a.id === editing.accountId || groupOf(a) !== 'investment').map(a => (
                  <button key={a.id} className={'acc press' + (toId === a.id ? ' on' : '')} onClick={() => { haptic('tick'); setToId(a.id) }}>
                    <AccIcon kind={a.kind} size={16} /><span>{a.id === editing.accountId ? 'রিইনভেস্ট' : a.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {(picked || type === 'transfer' || isProfit) && (
            <input className="note" value={note} placeholder={notePlaceholder} onChange={e => setNote(e.target.value)} />
          )}
        </div>

        <div className="sheet-bottom">
          <div className="amt-row">
            <button className="datechip" onClick={() => dateRef.current?.showPicker?.() ?? dateRef.current?.click()} aria-label="তারিখ বদলান">
              <CalendarDays size={14} /> {date === todayISO() ? 'আজ' : dayLabel(date)}
            </button>
            <input ref={dateRef} type="date" value={date} max={todayISO()} onChange={e => setDate(e.target.value || todayISO())} className="hidden-date" />
            <div className="amt-col">
              {exprText && <div className="expr" aria-label="হিসাব">{exprText}</div>}
              <div className={'amount-display ' + (exprText ? 'small ' : '') + (type === 'expense' ? 'out' : type === 'income' ? 'in' : '')}>{exprText && display !== '—' ? '= ' : ''}{display}</div>
            </div>
            <span style={{ width: 64 }} />
          </div>
          <div className="pad calc">
            {['1', '2', '3', '+', '4', '5', '6', '−', '7', '8', '9', '×', '.', '0', 'del', '÷'].map(k => (
              <button key={k} className={(OPS as readonly string[]).includes(k) ? 'op' : ''} onClick={() => press(k)}
                onContextMenu={k === 'del' ? e => { e.preventDefault(); haptic('tap'); setAmount('') } : undefined}
                aria-label={k === 'del' ? 'মুছুন (চেপে ধরলে সব মুছবে)' : k === '−' ? 'বিয়োগ' : k === '×' ? 'গুণ' : k === '÷' ? 'ভাগ' : k === '+' ? 'যোগ' : k}>{k === 'del' ? <Delete size={22} /> : k}</button>
            ))}
          </div>
          <button className="primary" disabled={!canSave} onClick={save}><Check size={20} style={{ verticalAlign: -4, marginRight: 6 }} />সেভ</button>
        </div>

        {askAccount && (
          <div className="pop-wrap" onClick={() => setAskAccount(false)}>
            <div className="pop" onClick={e => e.stopPropagation()}>
              <div className="pop-head">
                {type === 'expense' ? <><ArrowDown size={16} style={{ transform: 'rotate(180deg)' }} /> কোথা থেকে গেল?</> : <><ArrowDown size={16} /> কোন অ্যাকাউন্টে এলো?</>}
                <b className="num" style={{ marginLeft: 'auto' }}>{display}</b>
              </div>
              <div className="accgrid">
                {accounts.filter(a => type === 'income' ? groupOf(a) === 'main' : groupOf(a) === 'main' || groupOf(a) === 'savings').map(a => (
                  <button key={a.id} className={'acc big' + ((editing?.accountId ?? lastAcc) === a.id ? ' last' : '')} onClick={() => commit(a.id)}>
                    <AccIcon kind={a.kind} size={18} />
                    <span>{a.name}</span>
                    <small className="num">{fmt(balanceOf(a.id, a.opening, allTxns))}</small>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  )
}
