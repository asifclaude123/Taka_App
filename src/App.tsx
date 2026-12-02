import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Home as HomeIc, List, Plus, PieChart, Menu } from 'lucide-react'
import { db, ensurePlan, monthOf, seedIfEmpty, todayISO, type Txn } from './db'
import { NamesCtx, type Names } from './TxnRow'
import AddSheet from './AddSheet'
import Home from './screens/Home'
import Transactions from './screens/Transactions'
import Budget from './screens/Budget'
import More from './screens/More'

type Tab = 'home' | 'txns' | 'budget' | 'more'

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [month, setMonth] = useState(monthOf(todayISO()))
  const [sheet, setSheet] = useState<{ editing?: Txn } | null>(null)
  const [toastMsg, setToastMsg] = useState<{ msg: string; undo?: () => void } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    (async () => {
      await seedIfEmpty()
      await ensurePlan(monthOf(todayISO()))
      try { await navigator.storage?.persist?.() } catch { /* not supported */ }
      setReady(true)
    })()
  }, [])

  const toast = (msg: string, undo?: () => void) => {
    setToastMsg({ msg, undo })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setToastMsg(null), 5000)
  }

  const lines = useLiveQuery(() => db.lines.toArray(), [])
  const groups = useLiveQuery(() => db.groups.toArray(), [])
  const incomes = useLiveQuery(() => db.incomes.toArray(), [])
  const accounts = useLiveQuery(() => db.accounts.toArray(), [])
  const origins = useLiveQuery(() => db.origins.toArray(), [])
  const names: Names = useMemo(() => ({
    lines: new Map((lines ?? []).map(x => [x.id, x])),
    groups: new Map((groups ?? []).map(x => [x.id, x])),
    incomes: new Map((incomes ?? []).map(x => [x.id, x])),
    accounts: new Map((accounts ?? []).map(x => [x.id, x])),
    origins: new Map((origins ?? []).map(x => [x.id, x])),
  }), [lines, groups, incomes, accounts, origins])

  useEffect(() => { window.scrollTo(0, 0) }, [tab])

  if (!ready) return <div className="app" />

  const onEdit = (t: Txn) => setSheet({ editing: t })
  const TabBtn = ({ id, label, icon }: { id: Tab; label: string; icon: React.ReactNode }) => (
    <button className={'tab' + (tab === id ? ' on' : '')} onClick={() => setTab(id)} aria-label={label}>{icon}<span>{label}</span></button>
  )

  return (
    <NamesCtx.Provider value={names}>
      <div className="app">
        {tab === 'home' && <Home month={monthOf(todayISO())} onEdit={onEdit} goBudget={() => { setMonth(monthOf(todayISO())); setTab('budget') }} />}
        {tab === 'txns' && <Transactions month={month} setMonth={setMonth} onEdit={onEdit} />}
        {tab === 'budget' && <Budget month={month} setMonth={setMonth} toast={toast} />}
        {tab === 'more' && <More toast={toast} />}
      </div>
      <div className="tabs"><nav>
        <TabBtn id="home" label="Home" icon={<HomeIc size={22} />} />
        <TabBtn id="txns" label="লেনদেন" icon={<List size={22} />} />
        <button className="fab" onClick={() => setSheet({})} aria-label="নতুন লেনদেন"><Plus size={28} strokeWidth={2.5} /></button>
        <TabBtn id="budget" label="বাজেট" icon={<PieChart size={22} />} />
        <TabBtn id="more" label="আরও" icon={<Menu size={22} />} />
      </nav></div>
      {sheet && <AddSheet editing={sheet.editing} onClose={() => setSheet(null)} onSaved={toast} />}
      {toastMsg && (
        <div className="toast" role="status">{toastMsg.msg}
          {toastMsg.undo && <button onClick={() => { toastMsg.undo!(); setToastMsg(null) }}>Undo</button>}
        </div>
      )}
    </NamesCtx.Provider>
  )
}
