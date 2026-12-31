import { useLiveQuery } from 'dexie-react-hooks'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
import { db, uid, type Account } from '../db'
import { doExport, doExportCSV, ImportButton } from '../backup'
import { ask, askDelete } from '../confirm'
import SyncCard from '../SyncCard'
import RestoreSheet from '../RestoreSheet'
import { AccIcon } from '../AccIcon'
import { useState } from 'react'
import { getTheme, setTheme, type Theme } from '../theme'
import { haptic, hapticsOn, setHaptics, testVibration } from '../haptics'
import { Leaf, Smartphone, Sun } from 'lucide-react'
import { CalendarClock } from 'lucide-react'
import { SearchBar } from '../SearchSheet'
import { BarChart3, Bell, BellRing, FileSpreadsheet, HandCoins, History, Vibrate } from 'lucide-react'
import { disableReminders, enableReminders, pushSupported, pushWanted, testReminder } from '../reminders'
const KINDS: Account['kind'][] = ['cash', 'mobile', 'bank', 'card', 'savings'] // investments are managed on their own screen
import { balanceOf, fmt } from '../lib'

const THEMES: [Theme, string, typeof Sun][] = [['white', 'সাদা', Sun], ['green', 'সবুজ', Leaf], ['auto', 'অটো', Smartphone]]

function Ed({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  return <input className="ed" defaultValue={value} key={value} onBlur={e => { const t = e.target.value.trim(); if (t && t !== value) onCommit(t); else e.target.value = value }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

export default function More({ toast, onStats, onLoans, onSearch, onBills }: { toast: (m: string, undo?: () => void) => void; onStats: () => void; onLoans: () => void; onSearch: () => void; onBills: () => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const [theme, setT] = useState<Theme>(getTheme())
  const [hap, setHap] = useState(hapticsOn())
  const [showRestore, setShowRestore] = useState(false)
  const [vib, setVib] = useState<'unsupported' | 'blocked' | 'sent' | null>(null)
  const [rem, setRem] = useState(pushWanted())
  const [remBusy, setRemBusy] = useState(false)
  const toggleRem = async () => {
    setRemBusy(true)
    try {
      if (rem) { await disableReminders(); setRem(false); toast('রিমাইন্ডার বন্ধ হলো') }
      else { const err = await enableReminders(); if (err) toast(err); else { setRem(true); haptic('success'); toast('রিমাইন্ডার চালু: দিনে ৬ বার') } }
    } finally { setRemBusy(false) }
  }
  const preReset = (() => { try { return localStorage.getItem('taka-pre-reset') } catch { return null } })()
  const downloadPreReset = () => {
    if (!preReset) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([preReset], { type: 'application/json' })); a.download = 'taka-before-reset-2026-12.json'; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  const delAccount = async (a: Account) => {
    const used = all.some(t => t.accountId === a.id || t.toAccountId === a.id)
    if (used && !a.archived) { if (!(await ask({ title: `${a.name} লুকাবেন?`, body: 'এই অ্যাকাউন্টে লেনদেন আছে, তাই মুছে না দিয়ে লুকানো হবে। পরে আবার চালু করা যাবে।', yes: 'হ্যাঁ', no: 'না', danger: true }))) return }
    else if (!used && !(await askDelete(`${a.name} অ্যাকাউন্টটা মুছে যাবে।`))) return
    if (all.some(t => t.accountId === a.id || t.toAccountId === a.id)) { await db.accounts.update(a.id, { archived: !a.archived }); return toast(a.archived ? `${a.name} আবার চালু` : `${a.name} লুকানো হলো (লেনদেন আছে)`) }
    await db.accounts.delete(a.id); toast(`${a.name} বাদ দেওয়া হলো`, () => db.accounts.put(a))
  }

  return (
    <div className="screen">
      <div className="top"><h1 className="title">আরও</h1></div>
      <SearchBar onOpen={onSearch} />

      <div className="moregrid">
        <button className="mtile wide press" onClick={() => { haptic('tap'); onStats() }}><BarChart3 size={20} /><div><b>রিপোর্ট</b><span>দৈনিক, সাপ্তাহিক, মাসিক, কাস্টম: ট্রেন্ড, পাই, হিস্টোগ্রাম</span></div></button>
        <button className="mtile press" onClick={() => { haptic('tap'); onBills() }}><CalendarClock size={20} /><div><b>বিল</b><span>কোনটা কবে দিতে হবে</span></div></button>
        <button className="mtile press" onClick={() => { haptic('tap'); onLoans() }}><HandCoins size={20} /><div><b>ধার-দেনা</b><span>কে কত পাবে</span></div></button>
        <button className="mtile press" onClick={async () => { haptic('tap'); await doExportCSV() }}><FileSpreadsheet size={20} /><div><b>Excel (CSV)</b><span>সব লেনদেন</span></div></button>
      </div>

      <div className="eyebrow"><span>থিম</span></div>
      <div className="themeseg" role="radiogroup" aria-label="থিম" style={{ ['--i' as string]: THEMES.findIndex(t => t[0] === theme) }}>
        <span className="thumb" aria-hidden />
        {THEMES.map(([k, label, Icon]) => (
          <button key={k} role="radio" aria-checked={theme === k} className={theme === k ? 'on' : ''} onClick={() => { if (theme === k) return; haptic('tick'); setTheme(k); setT(k) }}>
            <Icon size={18} strokeWidth={2.2} /><span>{label}</span>
          </button>
        ))}
      </div>
      <p className="themehint">{theme === 'auto' ? 'ফোনের লাইট বা ডার্ক মোড অনুযায়ী নিজে বদলাবে' : theme === 'green' ? 'গাঢ় সবুজ, রাতে চোখে আরাম' : 'হালকা ক্রিম, দিনের আলোয় পরিষ্কার'}</p>

      <div className="card list" style={{ marginTop: 8 }}>
        <button className="item" onClick={() => { const v = !hap; setHaptics(v); setHap(v); if (v) haptic('success') }} aria-pressed={hap}>
          <div className="ic"><Vibrate size={17} /></div>
          <div className="grow"><div className="t1">ভাইব্রেশন (হ্যাপটিক)</div><div className="t2">ট্যাপ, সেভ আর ডিলিটে হালকা কম্পন</div></div>
          <span className={'switch' + (hap ? ' on' : '')}><i /></span>
        </button>
        <button className="item press" onClick={() => { const r = testVibration(); setVib(r) }}>
          <div className="ic"><Vibrate size={17} /></div>
          <div className="grow"><div className="t1">ভাইব্রেশন পরীক্ষা করুন</div><div className="t2">চাপলে দুবার কাঁপার কথা</div></div>
        </button>
        {vib && (
          <div className="vibresult">
            {vib === 'unsupported' && <><b>এই ব্রাউজারে ভাইব্রেশন নেই।</b><span>Android-এ Chrome দিয়ে ইন্সটল করা অ্যাপে কাজ করে। iPhone-এ ওয়েব অ্যাপ ভাইব্রেট করতে পারে না।</span></>}
            {vib === 'blocked' && <><b>Chrome ভাইব্রেশন আটকে দিয়েছে।</b><span>অ্যাপটা পুরো বন্ধ করে আবার খুলুন, তারপর আবার চাপুন। ফোনের Battery saver চালু থাকলে বন্ধ করে দেখুন।</span></>}
            {vib === 'sent' && <><b>অ্যাপ থেকে ভাইব্রেশন পাঠানো হয়েছে।</b><span>টের না পেলে সমস্যা ফোনের সেটিংয়ে: Samsung-এ সাউন্ড মোড <b>Mute</b> থাকলে কোনো অ্যাপই ভাইব্রেট করতে পারে না। নোটিফিকেশন বার নামিয়ে সাউন্ড আইকন চেপে <b>Vibrate</b> বা <b>Sound</b> করুন। তারপর Settings → Sounds and vibration → Vibration intensity-তে "Touch interaction" বাড়িয়ে দিন।</span></>}
          </div>
        )}
      </div>

      <div className="eyebrow"><span>দৈনিক রিমাইন্ডার</span></div>
      <div className="card list">
        <button className="item press" disabled={remBusy} onClick={toggleRem} aria-pressed={rem}>
          <div className="ic"><Bell size={17} /></div>
          <div className="grow"><div className="t1">এন্ট্রির রিমাইন্ডার</div><div className="t2">{pushSupported() ? 'সকাল ৯টা, দুপুর ১২টা, বিকেল ৩টা, সন্ধ্যা ৬টা, রাত ৯টা ও ১১টা' : 'এই ব্রাউজারে চলে না, Chrome-এ ইন্সটল করা অ্যাপে চালু করুন'}</div></div>
          <span className={'switch' + (rem ? ' on' : '')}><i /></span>
        </button>
        {rem && <button className="addrow press" onClick={async () => { const ok = await testReminder(); toast(ok ? 'পরীক্ষার নোটিফিকেশন পাঠানো হলো' : 'পাঠানো যায়নি, রিমাইন্ডার বন্ধ করে আবার চালু করুন') }}><BellRing size={16} /> এখনই একটা পরীক্ষা পাঠান</button>}
      </div>

      <div className="eyebrow"><span>ক্লাউড সিঙ্ক</span></div>
      <SyncCard toast={toast} />
      <div className="card list" style={{ marginTop: 8 }}>
        <button className="item press" onClick={() => setShowRestore(true)}>
          <div className="ic"><History size={17} /></div>
          <div className="grow"><div className="t1">আগের ভার্সন ফেরত আনুন</div><div className="t2">ভুল করে কিছু মুছে বা জিরো হয়ে গেলে</div></div>
        </button>
      </div>
      {showRestore && <RestoreSheet onClose={() => setShowRestore(false)} toast={toast} />}

      <div className="eyebrow"><span>অ্যাকাউন্ট</span></div>
      <div className="card list">
        {accounts.filter(a => a.kind !== 'investment' && a.kind !== 'loan').map(a => (
          <div key={a.id} className="lrow" style={{ opacity: a.archived ? .5 : 1 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
              <button className="iconbtn" style={{ color: 'var(--green-ink)', background: 'var(--track)' }} aria-label="ধরন বদলান" onClick={() => db.accounts.update(a.id, { kind: KINDS[(KINDS.indexOf(a.kind) + 1) % KINDS.length] })}><AccIcon kind={a.kind} size={15} /></button>
              <Ed value={a.name} onCommit={name => db.accounts.update(a.id, { name })} />
            </div>
            <span className="amt">{fmt(balanceOf(a.id, a.opening, all))}</span>
            <button className="iconbtn" onClick={() => delAccount(a)} aria-label="বাদ দিন"><Trash2 size={15} /></button>
            <div className="meta">শুরুর ব্যালেন্স ৳<input className="ed" style={{ width: 90, margin: 0 }} inputMode="decimal" defaultValue={a.opening / 100} key={a.opening}
              onBlur={e => { const p = Math.round((parseFloat(e.target.value) || 0) * 100); if (p !== a.opening) db.accounts.update(a.id, { opening: p }) }} /></div>
          </div>
        ))}
        <button className="addrow" onClick={() => db.accounts.add({ id: uid(), name: 'নতুন অ্যাকাউন্ট', kind: 'cash', opening: 0, order: accounts.filter(a => a.kind !== 'investment' && a.kind !== 'loan').length })}><Plus size={16} /> অ্যাকাউন্ট যোগ করুন</button>
      </div>

      <div className="eyebrow"><span>ব্যাকআপ</span></div>
      <div className="card list">
        <button className="item" onClick={doExport}><div className="ic"><Download size={17} /></div><div className="grow"><div className="t1">ব্যাকআপ নিন</div><div className="t2">JSON ফাইল, Google Drive-এ রেখে দিন</div></div></button>
        {preReset && <button className="item" onClick={downloadPreReset}><div className="ic"><Download size={17} /></div><div className="grow"><div className="t1">রিসেটের আগের ডেটা</div><div className="t2">ডিসেম্বর ২০২৬-এর রিসেটের আগের পুরো কপি, JSON ফাইল</div></div></button>}
        <ImportButton className="item" toast={toast}><div className="ic"><Upload size={17} /></div><div className="grow"><div className="t1">ফাইল থেকে ডেটা আনুন</div><div className="t2">ফাইল ম্যানেজার থেকে JSON বেছে নিন। বর্তমান ডেটা বদলে যাবে</div></div></ImportButton>
      </div>
      <p className="foot">Taka v{__APP_VERSION__} · ডেটা ফোনে থাকে, সিঙ্ক চালু থাকলে ক্লাউডেও তালাবদ্ধ কপি থাকে</p>
    </div>
  )
}
