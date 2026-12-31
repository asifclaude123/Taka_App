// Taka sync server. Stores one encrypted snapshot per user ("vault"),
// and sends the daily entry reminders (Web Push) on a schedule.
import { buildPushPayload } from '@block65/webcrypto-web-push'

// The server never sees the passphrase or the plain data: the app encrypts on the phone.
const ALLOWED = [
  'https://asifclaude123.github.io',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:4174',
]
const MAX_BYTES = 1_900_000 // D1 row limit is 2 MB
const KEEP_BACKUPS = 300

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || ''
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
      'Access-Control-Allow-Methods': 'GET,PUT,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization,Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    }
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    const url = new URL(req.url)
    if (url.pathname === '/') return json({ ok: true, app: 'taka-sync' })

    // ---- push reminders (no sync token needed: a subscription only receives the fixed reminders) ----
    try {
      if (url.pathname === '/v1/push/key' && req.method === 'GET') return json({ publicKey: (await vapidKeys(env)).publicKey })
      if (url.pathname === '/v1/push/subscribe' && req.method === 'POST') {
        const sub = parseSub(await req.json().catch(() => null))
        if (!sub) return json({ error: 'bad subscription' }, 400)
        await env.DB.prepare('INSERT INTO push_subs (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth')
          .bind(sub.endpoint, sub.keys.p256dh, sub.keys.auth, Date.now()).run()
        return json({ ok: true })
      }
      if (url.pathname === '/v1/push/unsubscribe' && req.method === 'POST') {
        const body = await req.json().catch(() => null)
        if (!body || typeof body.endpoint !== 'string') return json({ error: 'bad request' }, 400)
        await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(body.endpoint).run()
        return json({ ok: true })
      }
      // Upcoming bills for this phone (name, amount, due date), so a reminder can be sent the day before.
      if (url.pathname === '/v1/push/bills' && req.method === 'POST') {
        const body = await req.json().catch(() => null)
        const bills = body && Array.isArray(body.bills) ? body.bills : null
        if (!body || typeof body.endpoint !== 'string' || !bills || bills.length > 200) return json({ error: 'bad request' }, 400)
        const clean = bills.filter(b => b && typeof b.name === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due) && Number.isFinite(b.amount))
          .map(b => ({ name: b.name.slice(0, 60), amount: Math.round(b.amount), due: b.due }))
        const known = await env.DB.prepare('SELECT endpoint FROM push_subs WHERE endpoint = ?').bind(body.endpoint).first()
        if (!known) return json({ error: 'not subscribed' }, 404)
        await env.DB.prepare('INSERT INTO bill_alerts (endpoint, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
          .bind(body.endpoint, JSON.stringify(clean), Date.now()).run()
        return json({ ok: true, count: clean.length })
      }
      if (url.pathname === '/v1/push/test' && req.method === 'POST') {
        const body = await req.json().catch(() => null)
        const row = body && typeof body.endpoint === 'string' && await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs WHERE endpoint = ?').bind(body.endpoint).first()
        if (!row) return json({ error: 'not subscribed' }, 404)
        const status = await sendOne(env, row, { title: 'Taka রিমাইন্ডার চালু আছে', body: 'দিনে ৬ বার এভাবে মনে করিয়ে দেওয়া হবে।', tag: 'taka-test' })
        return json({ ok: status < 300, status })
      }
    } catch (e) {
      return json({ error: 'server error' }, 500)
    }

    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    if (!/^[a-f0-9]{64}$/.test(token)) return json({ error: 'unauthorized' }, 401)
    // Store only a hash of the token, so the database never holds the value the app sends.
    const id = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('taka:' + token)))

    try {
      if (url.pathname === '/v1/meta' && req.method === 'GET') {
        const row = await env.DB.prepare('SELECT version, updated_at FROM vaults WHERE id = ?').bind(id).first()
        return json({ version: row?.version ?? 0, updatedAt: row?.updated_at ?? null })
      }
      if (url.pathname === '/v1/vault' && req.method === 'GET') {
        const row = await env.DB.prepare('SELECT data, version, updated_at FROM vaults WHERE id = ?').bind(id).first()
        return json(row ? { version: row.version, updatedAt: row.updated_at, data: row.data } : { version: 0, data: null })
      }
      if (url.pathname === '/v1/vault' && req.method === 'PUT') {
        const body = await req.json().catch(() => null)
        if (!body || typeof body.data !== 'string' || !Number.isInteger(body.baseVersion)) return json({ error: 'bad request' }, 400)
        if (body.data.length > MAX_BYTES) return json({ error: 'too large' }, 413)
        const cur = await env.DB.prepare('SELECT data, version, updated_at FROM vaults WHERE id = ?').bind(id).first()
        const curVersion = cur?.version ?? 0
        if (curVersion !== body.baseVersion) return json({ error: 'conflict', version: curVersion }, 409)
        const next = curVersion + 1
        const now = Date.now()
        const stmts = []
        if (cur) {
          stmts.push(env.DB.prepare('INSERT OR REPLACE INTO vault_backups (id, version, data, updated_at) VALUES (?, ?, ?, ?)').bind(id, cur.version, cur.data, cur.updated_at))
          stmts.push(env.DB.prepare('DELETE FROM vault_backups WHERE id = ? AND version <= ?').bind(id, cur.version - KEEP_BACKUPS))
          stmts.push(env.DB.prepare('UPDATE vaults SET data = ?, version = ?, updated_at = ? WHERE id = ? AND version = ?').bind(body.data, next, now, id, curVersion))
        } else {
          stmts.push(env.DB.prepare('INSERT INTO vaults (id, data, version, updated_at) VALUES (?, ?, ?, ?)').bind(id, body.data, next, now))
        }
        const res = await env.DB.batch(stmts)
        if ((res.at(-1)?.meta?.changes ?? 0) !== 1) return json({ error: 'conflict', version: curVersion }, 409)
        return json({ version: next, updatedAt: now })
      }
      // Older copies of the vault (still encrypted), so the app can put an earlier state back.
      if (url.pathname === '/v1/backups' && req.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT version, updated_at FROM vault_backups WHERE id = ? ORDER BY version DESC LIMIT 300').bind(id).all()
        return json({ backups: results.map(r => ({ version: r.version, updatedAt: r.updated_at })) })
      }
      const bm = url.pathname.match(/^\/v1\/backups\/(\d+)$/)
      if (bm && req.method === 'GET') {
        const row = await env.DB.prepare('SELECT version, data, updated_at FROM vault_backups WHERE id = ? AND version = ?').bind(id, Number(bm[1])).first()
        return row ? json({ version: row.version, updatedAt: row.updated_at, data: row.data }) : json({ error: 'not found' }, 404)
      }
      return json({ error: 'not found' }, 404)
    } catch (e) {
      return json({ error: 'server error' }, 500)
    }
  },

  // Cron: 9am, 12pm, 3pm, 6pm, 9pm, 11pm Bangladesh time (UTC+6) — see wrangler.toml.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(sendReminders(env, new Date(event.scheduledTime)))
    ctx.waitUntil(sendBillAlerts(env, new Date(event.scheduledTime)))
  },
}

// ---------- push helpers ----------
const REMINDERS = {
  9: ['সকালের হিসাব', 'নাস্তা বা যাতায়াতে কিছু খরচ হলো? এখনই লিখে ফেলুন।'],
  12: ['দুপুরের চেক-ইন', 'সকাল থেকে যা খরচ হলো, ১ মিনিটে লিখে রাখুন।'],
  15: ['বিকেলের রিমাইন্ডার', 'আজকের খরচগুলো Taka-তে উঠেছে তো?'],
  18: ['সন্ধ্যার হিসাব', 'বাইরের খরচ, ট্রান্সফার, সব লিখে ফেলুন।'],
  21: ['রাতের চেক', 'বাজার বা অন্য কোনো খরচ বাকি থাকলে এখনই লিখুন।'],
  23: ['দিনের শেষ হিসাব', 'ঘুমানোর আগে আজকের সব এন্ট্রি মিলিয়ে নিন।'],
}

export function reminderFor(date) {
  const bdHour = (date.getUTCHours() + 6) % 24
  const r = REMINDERS[bdHour]
  return r ? { title: r[0], body: r[1], tag: 'taka-reminder' } : null
}

function parseSub(b) {
  const s = b && b.subscription
  if (!s || typeof s.endpoint !== 'string' || !s.endpoint.startsWith('https://') || s.endpoint.length > 2000) return null
  if (!s.keys || typeof s.keys.p256dh !== 'string' || typeof s.keys.auth !== 'string') return null
  return { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }
}

const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** VAPID keys are made once and kept in the database, so no secret has to be set up by hand. */
export async function vapidKeys(env) {
  const row = await env.DB.prepare("SELECT value FROM kv WHERE key = 'vapid'").first()
  if (row) return JSON.parse(row.value)
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const raw = await crypto.subtle.exportKey('raw', pair.publicKey)
  const keys = { publicKey: b64url(raw), privateKey: jwk.d }
  await env.DB.prepare("INSERT OR IGNORE INTO kv (key, value) VALUES ('vapid', ?)").bind(JSON.stringify(keys)).run()
  const saved = await env.DB.prepare("SELECT value FROM kv WHERE key = 'vapid'").first() // another request may have won the race
  return JSON.parse(saved.value)
}

async function sendOne(env, row, msg) {
  const keys = await vapidKeys(env)
  const payload = await buildPushPayload(
    { data: { ...msg, url: '/Taka_App/' }, options: { ttl: 3 * 3600, urgency: 'normal', topic: msg.tag } },
    { endpoint: row.endpoint, expirationTime: null, keys: { p256dh: row.p256dh, auth: row.auth } },
    { subject: 'mailto:asifmhofficial.21@gmail.com', publicKey: keys.publicKey, privateKey: keys.privateKey },
  )
  const res = await fetch(row.endpoint, payload)
  if (res.status === 404 || res.status === 410) await env.DB.prepare('DELETE FROM push_subs WHERE endpoint = ?').bind(row.endpoint).run()
  else if (res.status < 300) await env.DB.prepare('UPDATE push_subs SET last_ok = ? WHERE endpoint = ?').bind(Date.now(), row.endpoint).run()
  return res.status
}

export async function sendReminders(env, when) {
  const msg = reminderFor(when)
  if (!msg) return { sent: 0 }
  const { results } = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subs').all()
  let sent = 0
  for (const row of results ?? []) {
    try { if ((await sendOne(env, row, msg)) < 300) sent++ } catch { /* one bad subscription must not stop the rest */ }
  }
  return { sent }
}

// ---------- bill reminders: the day before, at 9 am and 9 pm Bangladesh time ----------
const bdDate = (d, plusDays = 0) => new Date(d.getTime() + 6 * 3600e3 + plusDays * 86400e3).toISOString().slice(0, 10)
const taka = p => '৳' + Math.round(p / 100).toLocaleString('en-IN')

export function billMessage(bills, now) {
  const bdHour = (now.getUTCHours() + 6) % 24
  if (bdHour !== 9 && bdHour !== 21) return null
  const tomorrow = bdDate(now, 1)
  const due = bills.filter(b => b.due === tomorrow)
  if (!due.length) return null
  const total = due.reduce((s, b) => s + b.amount, 0)
  const names = due.map(b => `${b.name} ${taka(b.amount)}`).join(', ')
  return { title: due.length === 1 ? `আগামীকাল বিলের শেষ দিন: ${due[0].name}` : `আগামীকাল ${due.length}টা বিলের শেষ দিন`, body: due.length === 1 ? `${taka(total)} দিতে হবে।` : `${names} · মোট ${taka(total)}`, tag: 'taka-bill' }
}

export async function sendBillAlerts(env, when) {
  const { results } = await env.DB.prepare('SELECT b.data, s.endpoint, s.p256dh, s.auth FROM bill_alerts b JOIN push_subs s ON s.endpoint = b.endpoint').all()
  let sent = 0
  for (const row of results ?? []) {
    try {
      const msg = billMessage(JSON.parse(row.data), when)
      if (msg && (await sendOne(env, row, msg)) < 300) sent++
    } catch { /* keep going */ }
  }
  return { sent }
}
