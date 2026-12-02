import { useRef } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Download, Plus, Trash2, Upload } from 'lucide-react'
import { db, exportAll, importAll, todayISO, uid, type Account } from '../db'
import { balanceOf, fmt } from '../lib'

function Ed({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  return <input className="ed" defaultValue={value} key={value} onBlur={e => { const t = e.target.value.trim(); if (t && t !== value) onCommit(t); else e.target.value = value }} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
}

export default function More({ toast }: { toast: (m: string, undo?: () => void) => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? []
  const origins = useLiveQuery(() => db.origins.orderBy('order').toArray(), []) ?? []
  const all = useLiveQuery(() => db.txns.toArray(), []) ?? []
  const file = useRef<HTMLInputElement>(null)

  const doExport = async () => {
    const data = await exportAll()
    const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
    const name = `taka-backup-${todayISO()}.json`
    const f = new File([blob], name, { type: 'application/json' })
    localStorage.setItem('taka-last-backup', todayISO())
    if (navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f], title: name }); return } catch { /* fall through to download */ }
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    localStorage.setItem('taka-last-backup', todayISO())
  }
  const doImport = async (f: File) => {
    try { await importAll(JSON.parse(await f.text())); toast('ব্যাকআপ থেকে সব ফিরিয়ে আনা হলো') }
    catch (e) { toast(e instanceof Error ? e.message : 'ফাইলটা পড়া যায়নি') }
  }
  const delAccount = async (a: Account) => {
    if (all.some(t => t.accountId === a.id || t.toAccountId === a.id)) { await db.accounts.update(a.id, { archived: !a.archived }); return toast(a.archived ? `${a.name} আবার চালু` : `${a.name} লুকানো হলো (লেনদেন আছে)`) }
    await db.accounts.delete(a.id); toast(`${a.name} বাদ দেওয়া হলো`, () => db.accounts.put(a))
  }

  return (
    <div className="screen">
      <div className="top"><h1 className="title">আরও</h1></div>

      <div className="eyebrow"><span>অ্যাকাউন্ট</span></div>
      <div className="card list">
        {accounts.map(a => (
          <div key={a.id} className="lrow" style={{ opacity: a.archived ? .5 : 1 }}>
            <Ed value={a.name} onCommit={name => db.accounts.update(a.id, { name })} />
            <span className="amt">{fmt(balanceOf(a.id, a.opening, all))}</span>
            <button className="iconbtn" onClick={() => delAccount(a)} aria-label="বাদ দিন"><Trash2 size={15} /></button>
            <div className="meta">শুরুর ব্যালেন্স ৳<input className="ed" style={{ width: 90, margin: 0 }} inputMode="decimal" defaultValue={a.opening / 100} key={a.opening}
              onBlur={e => { const p = Math.round((parseFloat(e.target.value) || 0) * 100); if (p !== a.opening) db.accounts.update(a.id, { opening: p }) }} /></div>
          </div>
        ))}
        <button className="addrow" onClick={() => db.accounts.add({ id: uid(), name: 'নতুন অ্যাকাউন্ট', kind: 'cash', opening: 0, order: accounts.length })}><Plus size={16} /> অ্যাকাউন্ট যোগ করুন</button>
      </div>

      <div className="eyebrow"><span>খরচের উৎস (Origin)</span></div>
      <div className="card list">
        {origins.map(o => (
          <div key={o.id} className="lrow" style={{ gridTemplateColumns: '1fr 28px' }}>
            <Ed value={o.name} onCommit={name => db.origins.update(o.id, { name })} />
            <button className="iconbtn" onClick={async () => { await db.origins.delete(o.id); toast(`${o.name} বাদ`, () => db.origins.put(o)) }} aria-label="বাদ দিন"><Trash2 size={15} /></button>
          </div>
        ))}
        <button className="addrow" onClick={() => db.origins.add({ id: uid(), name: 'নতুন উৎস', order: origins.length })}><Plus size={16} /> উৎস যোগ করুন</button>
      </div>

      <div className="eyebrow"><span>ব্যাকআপ</span></div>
      <div className="card list">
        <button className="item" onClick={doExport}><div className="ic"><Download size={17} /></div><div className="grow"><div className="t1">ব্যাকআপ নিন</div><div className="t2">JSON ফাইল, Google Drive-এ রেখে দিন</div></div></button>
        <button className="item" onClick={() => file.current?.click()}><div className="ic"><Upload size={17} /></div><div className="grow"><div className="t1">ব্যাকআপ থেকে ফেরত আনুন</div><div className="t2">বর্তমান সব ডেটা বদলে যাবে</div></div></button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) doImport(f); e.target.value = '' }} />
      </div>
      <p className="foot">Taka v{__APP_VERSION__} · সব ডেটা এই ফোনেই থাকে</p>
    </div>
  )
}
