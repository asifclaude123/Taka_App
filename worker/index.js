// Taka sync server. Stores one encrypted snapshot per user ("vault").
// The server never sees the passphrase or the plain data: the app encrypts on the phone.
const ALLOWED = [
  'https://asifclaude123.github.io',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://localhost:4174',
]
const MAX_BYTES = 1_900_000 // D1 row limit is 2 MB
const KEEP_BACKUPS = 10

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || ''
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED.includes(origin) ? origin : ALLOWED[0],
      'Access-Control-Allow-Methods': 'GET,PUT,OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization,Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    }
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    const url = new URL(req.url)
    if (url.pathname === '/') return json({ ok: true, app: 'taka-sync' })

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
      return json({ error: 'not found' }, 404)
    } catch (e) {
      return json({ error: 'server error' }, 500)
    }
  },
}
