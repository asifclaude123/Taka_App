import { useSyncExternalStore } from 'react'
import { AlertTriangle, Trash2 } from 'lucide-react'
import { haptic } from './haptics'

// One styled yes/no popup for the whole app (replaces the browser's confirm box).
interface Ask { title: string; body?: string; yes?: string; no?: string; danger?: boolean; resolve: (v: boolean) => void }
let current: Ask | null = null
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())

export function ask(o: Omit<Ask, 'resolve'>): Promise<boolean> {
  haptic(o.danger ? 'warn' : 'tap')
  return new Promise(resolve => { current = { ...o, resolve }; emit() })
}
export const askDelete = (what: string) => ask({ title: 'আপনি কি ডিলিট করতে চান?', body: what, yes: 'হ্যাঁ', no: 'না', danger: true })

function answer(v: boolean) { const c = current; current = null; emit(); haptic('tap'); c?.resolve(v) }

export function ConfirmHost() {
  const c = useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => current)
  if (!c) return null
  return (
    <div className="exitpop" onClick={() => answer(false)}>
      <div className="box" onClick={e => e.stopPropagation()} role="alertdialog" aria-label={c.title}>
        {c.danger ? <Trash2 size={28} style={{ color: 'var(--expense)' }} /> : <AlertTriangle size={28} style={{ color: 'var(--green)' }} />}
        <h4>{c.title}</h4>
        {c.body && <p>{c.body}</p>}
        <div className="btns">
          <button className="leave" style={c.danger ? undefined : { color: 'var(--ink)' }} onClick={() => answer(true)}>{c.yes ?? 'হ্যাঁ'}</button>
          <button className="stay" onClick={() => answer(false)}>{c.no ?? 'না'}</button>
        </div>
      </div>
    </div>
  )
}
