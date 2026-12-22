import { useEffect, useState } from 'react'
import { History, X } from 'lucide-react'
import { listVersions, loadVersion, restoreSnapshot, syncEnabled, type Version } from './sync'
import { groupTotal, type Snapshot } from './ledger'
import { fmt } from './lib'
import { ask } from './confirm'
import { haptic } from './haptics'
import { useDragClose } from './useDragClose'

interface Row { key: string; label: string; snap?: Snapshot; v?: Version; err?: boolean }

const when = (t: number) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

function summary(s: Snapshot) {
  const txns = s.txns
  return {
    main: groupTotal('main', s.accounts, txns),
    sav: groupTotal('savings', s.accounts, txns),
    inv: groupTotal('investment', s.accounts, txns),
    n: txns.length,
  }
}

/** Lists earlier copies (cloud versions, and the copy this phone kept before the restart) and puts one back. */
export default function RestoreSheet({ onClose, toast }: { onClose: () => void; toast: (m: string) => void }) {
  const drag = useDragClose(onClose)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    ;(async () => {
      const out: Row[] = []
      try {
        const raw = localStorage.getItem('taka-pre-reset')
        if (raw) out.push({ key: 'local', label: 'এই ফোনে রাখা কপি (রিসেটের ঠিক আগের)', snap: JSON.parse(raw) })
      } catch { /* ignore */ }
      if (syncEnabled()) {
        try {
          const vs = await listVersions()
          for (const v of vs.slice(0, 60)) out.push({ key: 'v' + v.version, label: (v.current ? 'এখনকার · ' : '') + when(v.updatedAt), v })
        } catch (e) { setError(e instanceof Error ? e.message : 'সার্ভারে পৌঁছানো যায়নি') }
      }
      if (!live) return
      setRows([...out])
      // open each version one by one to show what it holds
      for (const r of out) {
        if (r.snap || !r.v) continue
        try { r.snap = await loadVersion(r.v) } catch { r.err = true }
        if (!live) return
        setRows([...out])
      }
    })()
    return () => { live = false }
  }, [])

  const restore = async (r: Row) => {
    if (!r.snap || busy) return
    const s = summary(r.snap)
    if (!(await ask({ title: 'এই ভার্সনটা ফেরত আনবেন?', body: `${r.label}। কারেন্ট ${fmt(s.main)} · সেভিংস ${fmt(s.sav)} · ইনভেস্টমেন্ট ${fmt(s.inv)} · ${s.n}টা লেনদেন। ফোনের এখনকার ডেটার জায়গায় এটা বসবে, আর সব ডিভাইসে যাবে।`, yes: 'হ্যাঁ, ফেরত আনুন', no: 'না' }))) return
    setBusy(true)
    try { await restoreSnapshot(r.snap); haptic('success'); toast('আগের ভার্সন ফেরত এসেছে'); onClose() }
    catch (e) { toast(e instanceof Error ? e.message : 'ফেরত আনা যায়নি') }
    finally { setBusy(false) }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet tall" {...drag} role="dialog" aria-label="আগের ভার্সন">
        <div className="grab" />
        <div className="sheet-head">
          <span className="iconbtn big"><History size={20} /></span>
          <h3 style={{ flex: 1, textAlign: 'center' }}>আগের ভার্সন</h3>
          <button className="iconbtn big press" onClick={onClose} aria-label="বন্ধ"><X size={22} /></button>
        </div>
        <div className="sheet-scroll">
          <p className="muted" style={{ fontSize: 13.5, margin: '0 4px 10px' }}>প্রতিটা পরিবর্তনের পর ক্লাউডে একটা কপি থাকে। যে ভার্সনে অঙ্ক ঠিক ছিল সেটায় ট্যাপ করুন।</p>
          {error && <div className="card empty">{error}</div>}
          {!rows && <div className="card empty">খোঁজা হচ্ছে…</div>}
          {rows && !rows.length && !error && <div className="card empty">কোনো আগের ভার্সন নেই</div>}
          {rows && rows.length > 0 && (
            <div className="card list">
              {rows.map(r => {
                const s = r.snap ? summary(r.snap) : null
                return (
                  <button key={r.key} className="item press" disabled={!s || busy} onClick={() => restore(r)}>
                    <div className="grow">
                      <div className="t1">{r.label}</div>
                      <div className="t2">{s ? `কারেন্ট ${fmt(s.main)} · সেভিংস ${fmt(s.sav)} · ইনভেস্টমেন্ট ${fmt(s.inv)} · ${s.n}টা লেনদেন` : r.err ? 'খোলা যায়নি' : 'খোলা হচ্ছে…'}</div>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </>
  )
}
