import { useLiveQuery } from 'dexie-react-hooks'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
import { db, uid, type Account } from '../db'
import { doExport, ImportButton } from '../backup'
import { ask, askDelete } from '../confirm'
import SyncCard from '../SyncCard'
import { AccIcon } from '../AccIcon'
import { useState } from 'react'
import { getTheme, setTheme, type Theme } from '../theme'
import { haptic, hapticsOn, setHaptics } from '../haptics'
import { Vibrate } from 'lucide-react'
const KINDS: Account['kind'][] = ['cash', 'mobile', 'bank', 'card', 'savings']
import { balanceOf, fmt } from '../lib'

function Ed({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  return <input className="ed" defaultValue={value} key={value} onBlur={e => { const t = e.target.value.trim(); if (t && t !== value) onCommit(t); else e.target.value = value }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

export default function More({ toast }: { toast: (m: string, undo?: () => void) => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const [theme, setT] = useState<Theme>(getTheme())
  const [hap, setHap] = useState(hapticsOn())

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

      <div className="eyebrow"><span>থিম</span></div>
      <div className="card themepick">
        {([['white', 'সাদা'], ['green', 'সবুজ'], ['auto', 'ফোন অনুযায়ী']] as [Theme, string][]).map(([k, label]) => (
          <button key={k} className={theme === k ? 'on' : ''} onClick={() => { haptic('tick'); setTheme(k); setT(k) }} aria-pressed={theme === k}>
            <div className={'swatch ' + k}>৳</div>{label}
          </button>
        ))}
      </div>

      <div className="card list" style={{ marginTop: 8 }}>
        <button className="item" onClick={() => { const v = !hap; setHaptics(v); setHap(v); if (v) haptic('success') }} aria-pressed={hap}>
          <div className="ic"><Vibrate size={17} /></div>
          <div className="grow"><div className="t1">ভাইব্রেশন (হ্যাপটিক)</div><div className="t2">ট্যাপ, সেভ আর ডিলিটে হালকা কম্পন</div></div>
          <span className={'switch' + (hap ? ' on' : '')}><i /></span>
        </button>
      </div>

      <div className="eyebrow"><span>ক্লাউড সিঙ্ক</span></div>
      <SyncCard toast={toast} />

      <div className="eyebrow"><span>অ্যাকাউন্ট</span></div>
      <div className="card list">
        {accounts.map(a => (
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
        <button className="addrow" onClick={() => db.accounts.add({ id: uid(), name: 'নতুন অ্যাকাউন্ট', kind: 'cash', opening: 0, order: accounts.length })}><Plus size={16} /> অ্যাকাউন্ট যোগ করুন</button>
      </div>

      <div className="eyebrow"><span>ব্যাকআপ</span></div>
      <div className="card list">
        <button className="item" onClick={doExport}><div className="ic"><Download size={17} /></div><div className="grow"><div className="t1">ব্যাকআপ নিন</div><div className="t2">JSON ফাইল, Google Drive-এ রেখে দিন</div></div></button>
        <ImportButton className="item" toast={toast}><div className="ic"><Upload size={17} /></div><div className="grow"><div className="t1">ফাইল থেকে ডেটা আনুন</div><div className="t2">ফাইল ম্যানেজার থেকে JSON বেছে নিন। বর্তমান ডেটা বদলে যাবে</div></div></ImportButton>
      </div>
      <p className="foot">Taka v{__APP_VERSION__} · ডেটা ফোনে থাকে, সিঙ্ক চালু থাকলে ক্লাউডেও তালাবদ্ধ কপি থাকে</p>
    </div>
  )
}
