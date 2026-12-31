import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Home as HomeIc, List, Plus, PieChart, Menu } from 'lucide-react'
import { RESET_EPOCH } from './ledger'
import { db, getEpoch, ensurePlan, ensureSavings, monthOf, restartIfNeeded, restoreBudgetAmounts, seedIfEmpty, todayISO, type Txn } from './db'
import { budgetMonth } from './lib'
import { NamesCtx, type Names } from './TxnRow'
import { startSync, syncedThisLaunch, syncEnabled, syncNow } from './sync'
import { refreshReminders } from './reminders'
import AddSheet from './AddSheet'
import AccountsSheet from './AccountsSheet'
import InvestSheet, { type InvView } from './InvestSheet'
import LoanSheet, { type LoanView } from './LoanSheet'
import NewYearCard, { useNewYear } from './NewYear'
import ItemSheet, { type ItemSpec } from './ItemSheet'
import { Overlays, type Ov } from './Overlays'
import type { SearchScope } from './SearchSheet'
import type { DueBill } from './ledger'
import { billsToAnnounce, markAnnounced, useBillPushSync, useBills } from './bills'
import { BillPopup } from './BillsSheet'
import { SetupSheet, clearSetupLink, readSetupLink, type SetupSpec } from './setup'
import { haptic } from './haptics'
import { ghostClose, softly } from './motion'
import { ask, ConfirmHost } from './confirm'
import { LogOut } from 'lucide-react'
import Home from './screens/Home'
import Transactions from './screens/Transactions'
import Budget from './screens/Budget'
import More from './screens/More'

type Tab = 'home' | 'txns' | 'budget' | 'more'

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [month, setMonth] = useState(monthOf(todayISO()))
  const [bMonth, setBMonth] = useState(budgetMonth())
  const [sheet, setSheet] = useState<{ editing?: Txn; type?: 'expense' | 'income' | 'transfer'; from?: string; to?: string } | null>(null)
  const [toastMsg, setToastMsg] = useState<{ msg: string; undo?: () => void } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const bills = useBills()
  useBillPushSync(bills)
  const [billPop, setBillPop] = useState<DueBill[]>([])
  const [setup, setSetup] = useState<SetupSpec | null>(() => readSetupLink())
  const [restarted, setRestarted] = useState(false)

  useEffect(() => {
    (async () => {
      await seedIfEmpty()
      await ensureSavings()
      startSync() // watches every change from here on
      // Get the cloud copy first, so a restart done on another phone is taken, not done twice.
      // Only needed while the one-time restart is still pending; otherwise open at once and sync behind.
      if (syncEnabled()) {
        if (getEpoch() < RESET_EPOCH) { try { await Promise.race([syncNow(), new Promise(r => setTimeout(r, 6000))]) } catch { /* offline */ } }
        else void syncNow().catch(() => { /* offline: tries again later */ })
      }
      // Only restart when the cloud copy was checked first: a phone that restarts without it can push
      // ৳0 balances over numbers typed on another phone.
      if (!syncEnabled() || syncedThisLaunch()) { if (await restartIfNeeded()) setRestarted(true) }
      await restoreBudgetAmounts()
      await ensurePlan(budgetMonth())
      try { await navigator.storage?.persist?.() } catch { /* not supported */ }
      void refreshReminders()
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
  // a setup link opened while the app is already running
  useEffect(() => {
    const onHash = () => { const s = readSetupLink(); if (s) setSetup(s) }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Bills due tomorrow (or today): a square popup, at most once every 12 hours per bill.
  const billsKey = bills.map(b => b.key + b.due).join(',')
  useEffect(() => {
    if (!ready) return
    const check = () => { const due = billsToAnnounce(bills); if (due.length) { markAnnounced(due); setBillPop(due); haptic('warn') } }
    const t = setTimeout(check, 900)
    const onVis = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVis) }
  }, [ready, billsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Tell the person once that the ledger was restarted, and offer to type in today's balances.
  useEffect(() => {
    if (!ready || !restarted) return
    setRestarted(false)
    void ask({ title: 'নতুন করে শুরু', body: 'সব লেনদেন মুছে সব ব্যালেন্স ৳0 করা হয়েছে। বাজেট শুরু হবে ১ জানুয়ারি ২০২৭ থেকে, প্রতিটা খাতের বাজেট আগের মতোই আছে, খরচ কাটা শুরু হবে জানুয়ারি থেকে। আগের ডেটার একটা কপি আরও ট্যাবে রাখা আছে।', yes: 'পরে', no: 'এখন কত আছে বসাই' })
      .then(later => { if (!later) openAccounts('set') })
  }, [ready, restarted]) // eslint-disable-line react-hooks/exhaustive-deps

  // Android back button: close whatever is open, then go Home, then ask before leaving the app.
  const [showAccounts, setShowAccounts] = useState<false | 'view' | 'set'>(false)
  const [invStack, setInvStack] = useState<InvView[]>([])
  const invRef = useRef(invStack); invRef.current = invStack
  const [ovStack, setOvStack] = useState<Ov[]>([])
  const ovRef = useRef(ovStack); ovRef.current = ovStack
  const [loanStack, setLoanStack] = useState<LoanView[]>([])
  const loanRef = useRef(loanStack); loanRef.current = loanStack
  const [newYear, closeNewYear] = useNewYear()
  const [exitAsk, setExitAsk] = useState(false)
  const tabRef = useRef(tab); tabRef.current = tab
  const sheetRef = useRef(sheet); sheetRef.current = sheet
  const accRef = useRef(showAccounts); accRef.current = showAccounts
  const guardRef = useRef(true)
  const ensureGuard = () => { if (!guardRef.current) { history.pushState({ taka: 'guard' }, ''); guardRef.current = true } }
  useEffect(() => {
    if (history.state?.taka !== 'guard') history.pushState({ taka: 'guard' }, '')
    const onPop = () => {
      if (location.hash.startsWith('#setup=')) return // a setup link arrived, not a Back press
      // a sheet is closing (not just moving to another view inside it): animate it away
      const loanDepth = history.state?.taka === 'loan' ? Number(history.state.depth) || 0 : 0
      const invDepth = history.state?.taka === 'inv' ? Number(history.state.depth) || 0 : 0
      const ovDepth = history.state?.taka === 'ov' ? Number(history.state.depth) || 0 : 0
      if (!sheetRef.current && ovRef.current.length > ovDepth) { ghostClose(); setOvStack(st => st.slice(0, ovDepth)); return }
      if (sheetRef.current || (invRef.current.length && !invDepth) || (!invRef.current.length && loanRef.current.length && !loanDepth) || (!invRef.current.length && !loanRef.current.length && accRef.current)) ghostClose()
      if (sheetRef.current) setSheet(null)
      // history.go(-n) fires one popstate, so read the depth we landed on instead of popping one
      else if (invRef.current.length) { const d = history.state?.taka === 'inv' ? Number(history.state.depth) || 0 : 0; setInvStack(st => st.slice(0, d)) }
      else if (loanRef.current.length) { const d = history.state?.taka === 'loan' ? Number(history.state.depth) || 0 : 0; setLoanStack(st => st.slice(0, d)) }
      else if (accRef.current) setShowAccounts(false)
      else if (tabRef.current !== 'home') softly(() => setTab('home'))
      else { haptic('warn'); guardRef.current = false; setExitAsk(true) } // left the guard entry: ask first
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const stay = () => { haptic('tap'); setExitAsk(false); ensureGuard() }
  // A web app cannot always close itself. We are already on the first history entry here,
  // so try window.close(), and otherwise the very next Back press closes the app.
  const leave = () => {
    haptic('tap'); setExitAsk(false)
    try { window.close() } catch { /* not allowed */ }
    window.setTimeout(() => toast('বের হতে এখন Back চাপুন'), 150)
  }
  const goTab = (t: Tab) => {
    if (t === tab) return
    haptic('tap')
    ensureGuard()
    if (tab === 'home') { history.pushState({ taka: 'tab' }, ''); softly(() => setTab(t)) }
    else if (t === 'home') history.back()
    else softly(() => setTab(t))
  }
  const openSheet = (s: { editing?: Txn; type?: 'expense' | 'income' | 'transfer'; from?: string; to?: string }) => {
    ensureGuard()
    if (accRef.current) { setShowAccounts(false); history.replaceState({ taka: 'sheet' }, '') }
    else history.pushState({ taka: 'sheet' }, '')
    setSheet(s)
  }
  const closeSheet = () => history.back()
  const openAccounts = (mode: 'view' | 'set' = 'view') => { ensureGuard(); history.pushState({ taka: 'accounts' }, ''); setShowAccounts(mode) }
  // Investment screens are a small stack (list → one investment → an action); Back walks it.
  const invPush = (v: InvView) => { ensureGuard(); const depth = invRef.current.length + 1; history.pushState({ taka: 'inv', depth }, ''); invRef.current = [...invRef.current, v]; setInvStack(invRef.current) }
  const invBack = () => history.back()
  const invCloseAll = () => { const n = invRef.current.length; if (n) history.go(-n) }
  const openInvest = () => invPush({ v: 'list' })
  const loanPush = (v: LoanView) => { ensureGuard(); const depth = loanRef.current.length + 1; history.pushState({ taka: 'loan', depth }, ''); loanRef.current = [...loanRef.current, v]; setLoanStack(loanRef.current) }
  const loanCloseAll = () => { const n = loanRef.current.length; if (n) history.go(-n) }
  const openLoans = () => loanPush({ v: 'list' })
  const ovPush = (o: Ov) => { ensureGuard(); const depth = ovRef.current.length + 1; history.pushState({ taka: 'ov', depth }, ''); ovRef.current = [...ovRef.current, o]; setOvStack(ovRef.current) }
  const openItem = (spec: ItemSpec) => ovPush({ k: 'item', spec })
  const openStats = () => ovPush({ k: 'reports' })
  const openSearch = (scope: SearchScope = 'all') => ovPush({ k: 'search', scope })
  const openBills = () => ovPush({ k: 'bills' })
  const openPay = (bill: DueBill) => ovPush({ k: 'pay', bill })

  if (!ready) return <div className="app" />

  const onEdit = (t: Txn) => openSheet({ editing: t })
  const TabBtn = ({ id, label, icon }: { id: Tab; label: string; icon: React.ReactNode }) => (
    <button className={'tab' + (tab === id ? ' on' : '')} onClick={() => goTab(id)} aria-label={label}>{icon}<span>{label}</span></button>
  )

  return (
    <NamesCtx.Provider value={names}>
      <div className="app">
        {tab === 'home' && <Home month={monthOf(todayISO())} onEdit={onEdit} goBudget={() => { setBMonth(budgetMonth()); goTab('budget') }} toast={toast} bMonth={bMonth} onAccounts={openAccounts} onInvest={openInvest} onStats={openStats} onLoans={openLoans} onSearch={() => openSearch('all')} onBills={openBills} onPay={openPay} bills={bills} onSave={(dir: 'in' | 'out') => openSheet(dir === 'in' ? { type: 'transfer', to: 'savings' } : { type: 'transfer', from: 'savings' })} />}
        {tab === 'txns' && <Transactions month={month} setMonth={setMonth} onEdit={onEdit} onSearch={() => openSearch('txns')} />}
        {tab === 'budget' && <Budget month={bMonth} setMonth={setBMonth} toast={toast} openItem={openItem} onSearch={() => openSearch('budget')} onSetup={setSetup} />}
        {tab === 'more' && <More toast={toast} onStats={openStats} onLoans={openLoans} onSearch={() => openSearch('all')} onBills={openBills} />}
      </div>
      <div className="tabs"><nav>
        <TabBtn id="home" label="Home" icon={<HomeIc size={22} />} />
        <TabBtn id="txns" label="লেনদেন" icon={<List size={22} />} />
        <button className="fab" onClick={() => { haptic('tap'); openSheet({}) }} aria-label="নতুন লেনদেন"><Plus size={28} strokeWidth={2.5} /></button>
        <TabBtn id="budget" label="বাজেট" icon={<PieChart size={22} />} />
        <TabBtn id="more" label="আরও" icon={<Menu size={22} />} />
      </nav></div>
      {showAccounts && <AccountsSheet mode={showAccounts} toast={toast} onClose={() => history.back()} onTransfer={(from?: string) => openSheet({ type: 'transfer', from })} onInvest={() => { setShowAccounts(false); history.replaceState({ taka: 'inv', depth: 1 }, ''); invRef.current = [{ v: 'list' }]; setInvStack(invRef.current) }} />}
      {invStack.length > 0 && <InvestSheet view={invStack[invStack.length - 1]} push={invPush} back={invBack} closeAll={invCloseAll} toast={toast} onEditTxn={onEdit} />}
      {loanStack.length > 0 && <LoanSheet view={loanStack[loanStack.length - 1]} push={loanPush} back={() => history.back()} closeAll={loanCloseAll} toast={toast} onEditTxn={onEdit} />}
      {ovStack.map((o, i) => o.k === 'item'
        ? <ItemSheet key={i} spec={o.spec} onClose={() => history.back()} toast={toast} />
        : <Overlays key={i} ov={o} push={ovPush} onClose={() => history.back()} toast={toast} onEdit={onEdit} bills={bills} onLoans={openLoans} onInvest={openInvest} />)}
      {ready && setup && <SetupSheet spec={setup} onDone={() => { clearSetupLink(); setSetup(null) }} toast={toast} />}
      {newYear && !setup && <NewYearCard onClose={closeNewYear} />}
      {!newYear && !setup && billPop.length > 0 && <BillPopup bills={billPop} onClose={() => { haptic('tap'); setBillPop([]) }} onPay={b => { setBillPop([]); openPay(b) }} />}
      {sheet && <AddSheet editing={sheet.editing} initialType={sheet.type} initialFrom={sheet.from} initialTo={sheet.to} onClose={closeSheet} onSaved={toast} />}
      {exitAsk && (
        <div className="exitpop" onClick={stay}>
          <div className="box" onClick={e => e.stopPropagation()} role="alertdialog" aria-label="অ্যাপ থেকে বের হবেন?">
            <LogOut size={28} style={{ color: 'var(--expense)' }} />
            <h4>আপনি কি সত্যিই বের হয়ে যেতে চান?</h4>
            <p>আপনার সব ডেটা সেভ করা আছে। এখন আরেকবার Back চাপলেও অ্যাপ বন্ধ হবে।</p>
            <div className="btns"><button className="leave" onClick={leave}>বের হব</button><button className="stay" onClick={stay}>থাকব</button></div>
          </div>
        </div>
      )}
      <ConfirmHost />
      {toastMsg && (
        <div className="toast" role="status">{toastMsg.msg}
          {toastMsg.undo && <button onClick={() => { toastMsg.undo!(); setToastMsg(null) }}>Undo</button>}
        </div>
      )}
    </NamesCtx.Provider>
  )
}
