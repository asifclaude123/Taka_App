import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Home as HomeIc, List, Plus, PieChart, Menu } from 'lucide-react'
import { db, ensurePlan, monthOf, seedIfEmpty, todayISO, type Txn } from './db'
import { NamesCtx, type Names } from './TxnRow'
import { startSync } from './sync'
import AddSheet from './AddSheet'
import AccountsSheet from './AccountsSheet'
import { haptic } from './haptics'
import { LogOut } from 'lucide-react'
import Home from './screens/Home'
import Transactions from './screens/Transactions'
import Budget from './screens/Budget'
import More from './screens/More'

type Tab = 'home' | 'txns' | 'budget' | 'more'

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [month, setMonth] = useState(monthOf(todayISO()))
  const [sheet, setSheet] = useState<{ editing?: Txn; type?: 'expense' | 'income' | 'transfer'; from?: string } | null>(null)
  const [toastMsg, setToastMsg] = useState<{ msg: string; undo?: () => void } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    (async () => {
      await seedIfEmpty()
      await ensurePlan(monthOf(todayISO()))
      try { await navigator.storage?.persist?.() } catch { /* not supported */ }
      startSync()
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

  // Android back button: close whatever is open, then go Home, then ask before leaving the app.
  const [showAccounts, setShowAccounts] = useState(false)
  const [exitAsk, setExitAsk] = useState(false)
  const tabRef = useRef(tab); tabRef.current = tab
  const sheetRef = useRef(sheet); sheetRef.current = sheet
  const accRef = useRef(showAccounts); accRef.current = showAccounts
  useEffect(() => {
    if (history.state?.taka !== 'guard') history.pushState({ taka: 'guard' }, '')
    const onPop = () => {
      if (sheetRef.current) setSheet(null)
      else if (accRef.current) setShowAccounts(false)
      else if (tabRef.current !== 'home') setTab('home')
      else { haptic('warn'); setExitAsk(true) } // left the guard entry: ask first
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const stay = () => { haptic('tap'); setExitAsk(false); history.pushState({ taka: 'guard' }, '') }
  const leave = () => { haptic('tap'); setExitAsk(false); history.back() }
  const goTab = (t: Tab) => {
    if (t === tab) return
    haptic('tap')
    if (tab === 'home') { history.pushState({ taka: 'tab' }, ''); setTab(t) }
    else if (t === 'home') history.back()
    else setTab(t)
  }
  const openSheet = (s: { editing?: Txn; type?: 'expense' | 'income' | 'transfer'; from?: string }) => {
    if (accRef.current) { setShowAccounts(false); history.replaceState({ taka: 'sheet' }, '') }
    else history.pushState({ taka: 'sheet' }, '')
    setSheet(s)
  }
  const closeSheet = () => history.back()
  const openAccounts = () => { history.pushState({ taka: 'accounts' }, ''); setShowAccounts(true) }

  if (!ready) return <div className="app" />

  const onEdit = (t: Txn) => openSheet({ editing: t })
  const TabBtn = ({ id, label, icon }: { id: Tab; label: string; icon: React.ReactNode }) => (
    <button className={'tab' + (tab === id ? ' on' : '')} onClick={() => goTab(id)} aria-label={label}>{icon}<span>{label}</span></button>
  )

  return (
    <NamesCtx.Provider value={names}>
      <div className="app">
        {tab === 'home' && <Home month={monthOf(todayISO())} onEdit={onEdit} goBudget={() => { setMonth(monthOf(todayISO())); goTab('budget') }} toast={toast} onTransfer={(from?: string) => openSheet({ type: 'transfer', from })} onAccounts={openAccounts} />}
        {tab === 'txns' && <Transactions month={month} setMonth={setMonth} onEdit={onEdit} />}
        {tab === 'budget' && <Budget month={month} setMonth={setMonth} toast={toast} />}
        {tab === 'more' && <More toast={toast} />}
      </div>
      <div className="tabs"><nav>
        <TabBtn id="home" label="Home" icon={<HomeIc size={22} />} />
        <TabBtn id="txns" label="লেনদেন" icon={<List size={22} />} />
        <button className="fab" onClick={() => { haptic('tap'); openSheet({}) }} aria-label="নতুন লেনদেন"><Plus size={28} strokeWidth={2.5} /></button>
        <TabBtn id="budget" label="বাজেট" icon={<PieChart size={22} />} />
        <TabBtn id="more" label="আরও" icon={<Menu size={22} />} />
      </nav></div>
      {sheet && <AddSheet editing={sheet.editing} initialType={sheet.type} initialFrom={sheet.from} onClose={closeSheet} onSaved={toast} />}
      {showAccounts && <AccountsSheet onClose={() => history.back()} onTransfer={(from?: string) => openSheet({ type: 'transfer', from })} />}
      {exitAsk && (
        <div className="exitpop" onClick={stay}>
          <div className="box" onClick={e => e.stopPropagation()} role="alertdialog" aria-label="অ্যাপ থেকে বের হবেন?">
            <LogOut size={28} style={{ color: 'var(--expense)' }} />
            <h4>আপনি কি সত্যিই বের হয়ে যেতে চান?</h4>
            <p>আপনার সব ডেটা সেভ করা আছে।</p>
            <div className="btns"><button className="leave" onClick={leave}>বের হব</button><button className="stay" onClick={stay}>থাকব</button></div>
          </div>
        </div>
      )}
      {toastMsg && (
        <div className="toast" role="status">{toastMsg.msg}
          {toastMsg.undo && <button onClick={() => { toastMsg.undo!(); setToastMsg(null) }}>Undo</button>}
        </div>
      )}
    </NamesCtx.Provider>
  )
}
