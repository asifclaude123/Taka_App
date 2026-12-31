import { SYNC_URL } from './sync'

// Daily entry reminders through Web Push. The schedule lives on the server (6 times a day).
const KEY = 'taka-push'
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!SYNC_URL
export const pushWanted = () => localStorage.getItem(KEY) === 'on'

const toKey = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}
const post = (path: string, body: unknown) => fetch(SYNC_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

async function subscription(create: boolean) {
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (!sub && create) {
    const { publicKey } = await (await fetch(SYNC_URL + '/v1/push/key')).json()
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) })
  }
  return sub
}

/** Ask permission, subscribe, register with the server. Returns a Bangla error message, or '' on success. */
export async function enableReminders(): Promise<string> {
  if (!pushSupported()) return 'এই ব্রাউজারে নোটিফিকেশন চলে না। Android-এ Chrome দিয়ে ইন্সটল করা অ্যাপে চালু করুন।'
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return 'নোটিফিকেশনের অনুমতি দেওয়া হয়নি। ফোনের Settings → Apps → Taka (বা Chrome) → Notifications থেকে চালু করুন।'
  try {
    const sub = await subscription(true)
    if (!sub) return 'সাবস্ক্রাইব করা যায়নি'
    const r = await post('/v1/push/subscribe', { subscription: sub.toJSON() })
    if (!r.ok) return 'সার্ভারে রেজিস্টার করা যায়নি'
    localStorage.setItem(KEY, 'on')
    return ''
  } catch { return 'ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন' }
}

export async function disableReminders() {
  localStorage.setItem(KEY, 'off')
  try {
    const sub = await subscription(false)
    if (sub) { await post('/v1/push/unsubscribe', { endpoint: sub.endpoint }); await sub.unsubscribe() }
  } catch { /* offline: the server drops it when the push service reports it gone */ }
}

export async function testReminder(): Promise<boolean> {
  try {
    const sub = await subscription(false)
    if (!sub) return false
    return (await post('/v1/push/test', { endpoint: sub.endpoint })).ok
  } catch { return false }
}

/** On app start: keep the server's copy of this phone's subscription fresh. */
export async function refreshReminders() {
  if (!pushWanted() || !pushSupported() || Notification.permission !== 'granted') return
  try { const sub = await subscription(true); if (sub) await post('/v1/push/subscribe', { subscription: sub.toJSON() }) } catch { /* try next time */ }
}

/** Send this phone's upcoming bills to the server, so it can remind the day before even when the app is closed. */
export async function sendBillsToServer(bills: { name: string; amount: number; due: string }[]) {
  if (!pushWanted() || !pushSupported() || Notification.permission !== 'granted') return
  const sig = JSON.stringify(bills)
  if (sessionStorage.getItem('taka-bills-sent') === sig) return // nothing changed this session
  try {
    const sub = await subscription(false)
    if (!sub) return
    const r = await post('/v1/push/bills', { endpoint: sub.endpoint, bills })
    if (r.ok) sessionStorage.setItem('taka-bills-sent', sig)
  } catch { /* offline: next time */ }
}
