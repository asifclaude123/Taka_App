import { createContext, useContext } from 'react'
import { ArrowLeftRight, ArrowDownLeft } from 'lucide-react'
import type { Account, BudgetGroup, BudgetLine, IncomeSource, Origin, Txn } from './db'
import { dayLabel, fmt } from './lib'

export interface Names { lines: Map<string, BudgetLine>; groups: Map<string, BudgetGroup>; incomes: Map<string, IncomeSource>; accounts: Map<string, Account>; origins: Map<string, Origin> }
export const NamesCtx = createContext<Names>({ lines: new Map(), groups: new Map(), incomes: new Map(), accounts: new Map(), origins: new Map() })

export function txnTitle(t: Txn, n: Names) {
  if (t.type === 'transfer') return `${n.accounts.get(t.accountId)?.name ?? '?'} → ${n.accounts.get(t.toAccountId ?? '')?.name ?? '?'}`
  if (t.type === 'income') return n.incomes.get(t.incomeSourceId ?? '')?.name ?? 'আয়'
  return n.lines.get(t.budgetLineId ?? '')?.name ?? 'Unplanned'
}

export default function TxnRow({ t, onClick, showDate, hideAmount }: { t: Txn; onClick: () => void; showDate?: boolean; hideAmount?: boolean }) {
  const n = useContext(NamesCtx)
  const title = txnTitle(t, n)
  const line = n.lines.get(t.budgetLineId ?? '')
  const group = line ? n.groups.get(line.groupId)?.name : undefined
  const sub = [showDate ? dayLabel(t.date) : null, group, t.type !== 'transfer' ? n.accounts.get(t.accountId)?.name : null, t.note].filter(Boolean).join(' · ')
  return (
    <button className="item" onClick={onClick}>
      <div className={'ic' + (t.type === 'expense' ? ' out' : '')}>
        {t.type === 'transfer' ? <ArrowLeftRight size={17} /> : t.type === 'income' ? <ArrowDownLeft size={17} /> : (title.trim()[0] ?? '৳').toUpperCase()}
      </div>
      <div className="grow"><div className="t1">{title}</div><div className="t2">{sub}</div></div>
      <div className={'amt ' + (t.type === 'income' ? 'in' : t.type === 'expense' ? 'out' : 'muted')}>{hideAmount ? '৳ ••••' : <>{t.type === 'income' ? '+' : t.type === 'expense' ? '−' : ''}{fmt(t.amount)}</>}</div>
    </button>
  )
}
