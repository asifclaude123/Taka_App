import { useState } from 'react'
import { Cloud, CloudOff, Eye, EyeOff, RefreshCw } from 'lucide-react'
import { connect, disconnect, probe, SYNC_URL, syncNow, useSyncState } from './sync'
import { ask } from './confirm'

export const ago = (t?: number) => {
  if (!t) return 'এখনো হয়নি'
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 60) return 'এইমাত্র'
  if (s < 3600) return `${Math.floor(s / 60)} মিনিট আগে`
  if (s < 86400) return `${Math.floor(s / 3600)} ঘণ্টা আগে`
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function statusText(status: string, lastSync?: number) {
  if (status === 'syncing') return 'সিঙ্ক হচ্ছে…'
  if (status === 'offline') return 'অফলাইন, নেট এলে সিঙ্ক হবে'
  if (status === 'error') return 'সিঙ্ক হয়নি, আবার চেষ্টা হবে'
  return `সিঙ্ক হয়েছে ${ago(lastSync)}`
}

export default function SyncCard({ toast }: { toast: (m: string) => void }) {
  const st = useSyncState()
  const [pass, setPass] = useState('')
  const [pass2, setPass2] = useState('')
  const [show, setShow] = useState(false)
  const [step, setStep] = useState<'enter' | 'confirm'>('enter')
  const [busy, setBusy] = useState(false)

  if (!SYNC_URL) return <div className="card empty">সিঙ্ক সার্ভার এখনো চালু হয়নি।</div>

  if (st.status !== 'off') {
    return (
      <div className="card list">
        <div className="item">
          <div className="ic">{st.status === 'offline' || st.status === 'error' ? <CloudOff size={17} /> : <Cloud size={17} />}</div>
          <div className="grow"><div className="t1">ক্লাউড সিঙ্ক চালু</div><div className="t2">{statusText(st.status, st.lastSync)}</div></div>
          <button className="iconbtn" aria-label="এখনই সিঙ্ক" onClick={() => syncNow()}><RefreshCw size={17} className={st.status === 'syncing' ? 'spin' : ''} /></button>
        </div>
        <button className="addrow" style={{ color: 'var(--expense)' }} onClick={async () => {
          if (await ask({ title: 'এই ফোনে সিঙ্ক বন্ধ করবেন?', body: 'ফোনের আর ক্লাউডের ডেটা দুটোই থাকবে। পরে একই পাসওয়ার্ড দিয়ে আবার চালু করা যাবে।', yes: 'হ্যাঁ', no: 'না', danger: true })) { disconnect(); toast('এই ফোনে সিঙ্ক বন্ধ হলো') }
        }}>এই ফোনে সিঙ্ক বন্ধ করুন</button>
      </div>
    )
  }

  const go = async () => {
    if (pass.length < 8) return toast('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের দিন')
    setBusy(true)
    try {
      if (step === 'enter') {
        const p = await probe(pass)
        if (p.hasData) {
          const when = p.updatedAt ? new Date(p.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''
          if (!(await ask({ title: 'ক্লাউডে আপনার ডেটা পাওয়া গেছে', body: `শেষ আপডেট ${when}। ক্লাউডের ডেটা এই ফোনে আনলে ফোনের বর্তমান ডেটা বদলে যাবে।`, yes: 'হ্যাঁ, আনুন', no: 'না' }))) return
          await connect(pass, { useCloud: true })
          toast('ক্লাউড থেকে সব ডেটা চলে এসেছে')
          setPass('')
        } else {
          setStep('confirm')
          toast('এই পাসওয়ার্ডে ক্লাউডে কোনো ডেটা নেই')
        }
      } else {
        if (pass !== pass2) return toast('দুটো পাসওয়ার্ড মিলছে না')
        await connect(pass, { useCloud: false })
        toast('সিঙ্ক চালু হলো। পাসওয়ার্ডটা লিখে রাখুন')
        setPass(''); setPass2(''); setStep('enter')
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'সিঙ্ক চালু করা যায়নি')
    } finally { setBusy(false) }
  }

  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ fontWeight: 800 }}>ক্লাউড সিঙ্ক</div>
      <p className="muted" style={{ fontSize: 13.5, margin: '4px 0 12px' }}>
        চালু করলে প্রতিটা পরিবর্তন নিজে থেকে ক্লাউডে কপি হবে। নতুন ফোনে একই পাসওয়ার্ড দিলেই সব ডেটা ফিরে আসবে। ডেটা ফোনেই তালাবদ্ধ হয়, পাসওয়ার্ড ছাড়া কেউ পড়তে পারে না। <b>পাসওয়ার্ড ভুলে গেলে ক্লাউডের ডেটা আর খোলা যাবে না।</b>
      </p>
      <div className="search" style={{ marginBottom: 8 }}>
        <input type={show ? 'text' : 'password'} placeholder="সিঙ্ক পাসওয়ার্ড (৮+ অক্ষর)" value={pass} autoComplete="new-password" onChange={e => { setPass(e.target.value); setStep('enter') }} />
        <button className="iconbtn" onClick={() => setShow(!show)} aria-label="পাসওয়ার্ড দেখুন">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      </div>
      {step === 'confirm' && (<>
        <p style={{ fontSize: 13, margin: '0 0 8px', color: 'var(--expense)', fontWeight: 600 }}>এই পাসওয়ার্ডে ক্লাউডে কোনো ডেটা নেই। নতুন ফোনে আগের ডেটা আনতে চাইলে পাসওয়ার্ড ঠিক লিখেছেন কিনা দেখুন। প্রথমবার চালু করলে পাসওয়ার্ডটা আবার লিখে নিশ্চিত করুন।</p>
        <div className="search" style={{ marginBottom: 8 }}>
          <input type={show ? 'text' : 'password'} placeholder="পাসওয়ার্ড আবার লিখুন" value={pass2} autoComplete="new-password" onChange={e => setPass2(e.target.value)} />
        </div>
      </>)}
      <button className="primary" disabled={busy} onClick={go}>{busy ? 'অপেক্ষা করুন…' : step === 'confirm' ? 'নতুন সিঙ্ক চালু করুন' : 'সিঙ্ক চালু করুন'}</button>
    </div>
  )
}
