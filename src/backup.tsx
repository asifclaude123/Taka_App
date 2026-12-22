import { useRef, type ReactNode } from 'react'
import { db, ensurePlan, exportAll, importAll, todayISO } from './db'
import { budgetMonth } from './lib'
import { ask } from './confirm'

export async function doExport() {
  const data = await exportAll()
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })
  const name = `taka-backup-${todayISO()}.json`
  localStorage.setItem('taka-last-backup', todayISO())
  const f = new File([blob], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f], title: name }); return } catch { /* fall back to download */ }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export function daysSinceBackup() {
  const d = localStorage.getItem('taka-last-backup')
  if (!d) return Infinity
  return Math.floor((Date.parse(todayISO()) - Date.parse(d)) / 864e5)
}

/** Opens the phone's file manager and loads a Taka JSON file. */
export function ImportButton({ className, children, toast, onDone }: { className?: string; children: ReactNode; toast: (m: string) => void; onDone?: () => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const load = async (f: File) => {
    try {
      const data = JSON.parse(await f.text())
      const hasData = (await db.txns.count()) > 0 || (await db.groups.count()) > 0
      if (hasData && !(await ask({ title: 'ফাইলের ডেটা আনবেন?', body: 'অ্যাপের বর্তমান সব ডেটা এই ফাইলের ডেটা দিয়ে বদলে যাবে।', yes: 'হ্যাঁ, আনুন', no: 'না', danger: true }))) return
      await importAll(data)
      await ensurePlan(budgetMonth()) // the budget being followed always has a plan
      localStorage.setItem('taka-last-backup', todayISO())
      toast('ফাইল থেকে সব ডেটা লোড হলো')
      onDone?.()
    } catch (e) {
      toast(e instanceof SyntaxError ? 'ফাইলটা পড়া যায়নি, এটা JSON ফাইল না' : e instanceof Error ? e.message : 'ফাইলটা পড়া যায়নি')
    }
  }
  return (
    <>
      <button className={className} onClick={() => ref.current?.click()}>{children}</button>
      {/* No accept filter: Android file managers often hide .json files when a type filter is set */}
      <input ref={ref} type="file" hidden onChange={e => { const f = e.target.files?.[0]; if (f) load(f); e.target.value = '' }} />
    </>
  )
}
