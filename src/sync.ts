import { useSyncExternalStore } from 'react'
import { db, ensureSavings, exportAll, getEpoch, setEpoch, writeSnapshot } from './db'
import { mergeSnapshots, pullDecision, TABLES, type Snapshot } from './ledger'

/*
 * Encrypted cloud sync.
 * - The passphrase never leaves the phone. Two keys are derived from it:
 *   an id (which vault to use) and an AES key (to lock the data).
 * - The whole database is gzipped, encrypted, and stored as one snapshot.
 * - The server keeps a version number; a write only succeeds on top of the version the phone last saw.
 */

export const SYNC_URL: string = (import.meta.env.VITE_SYNC_URL as string | undefined)?.replace(/\/$/, '') ?? ''
const CFG_KEY = 'taka-sync'

interface Cfg { id: string; key: string; version: number; dirty: boolean; lastSync?: number }
export type SyncState = 'off' | 'idle' | 'syncing' | 'offline' | 'error'

let state: { status: SyncState; lastSync?: number; message?: string } = { status: 'off' }
const listeners = new Set<() => void>()
const set = (s: Partial<typeof state>) => { state = { ...state, ...s }; listeners.forEach(l => l()) }
export const useSyncState = () => useSyncExternalStore(cb => { listeners.add(cb); return () => listeners.delete(cb) }, () => state)

const readCfg = (): Cfg | null => { try { return JSON.parse(localStorage.getItem(CFG_KEY) ?? 'null') } catch { return null } }
const writeCfg = (c: Cfg | null) => { if (c) localStorage.setItem(CFG_KEY, JSON.stringify(c)); else localStorage.removeItem(CFG_KEY) }
export const syncEnabled = () => !!readCfg()

// ---------- crypto ----------
const enc = new TextEncoder()
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u))
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0))
const toHex = (u: Uint8Array) => [...u].map(b => b.toString(16).padStart(2, '0')).join('')

async function derive(pass: string) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits'])
  const bits = (salt: string) => crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 250_000 }, base, 256)
  const [idBits, keyBits] = await Promise.all([bits('taka-sync-id-v1'), bits('taka-sync-key-v1')])
  return { id: toHex(new Uint8Array(idBits)), key: b64(new Uint8Array(keyBits)) }
}
const aesKey = (k: string) => crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, ['encrypt', 'decrypt'])

async function streamBytes(input: Uint8Array, t: CompressionStream | DecompressionStream) {
  const s = new Blob([input as BlobPart]).stream().pipeThrough(t)
  return new Uint8Array(await new Response(s).arrayBuffer())
}

async function seal(obj: unknown, key: string) {
  const zipped = await streamBytes(enc.encode(JSON.stringify(obj)), new CompressionStream('gzip'))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key), zipped as BufferSource))
  const out = new Uint8Array(iv.length + ct.length); out.set(iv); out.set(ct, iv.length)
  return 'v1.' + b64(out)
}
async function open(data: string, key: string) {
  const raw = unb64(data.replace(/^v1\./, ''))
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await aesKey(key), raw.slice(12)))
  const text = new TextDecoder().decode(await streamBytes(plain, new DecompressionStream('gzip')))
  return JSON.parse(text) as Snapshot
}

// ---------- server ----------
async function api(path: string, id: string, init?: RequestInit) {
  const r = await fetch(SYNC_URL + path, { ...init, headers: { Authorization: 'Bearer ' + id, 'Content-Type': 'application/json' }, cache: 'no-store' })
  return { status: r.status, body: await r.json().catch(() => ({})) }
}

// ---------- local apply ----------
let applying = false

async function replaceLocal(snap: Snapshot) {
  applying = true
  try { await writeSnapshot(snap); setEpoch(snap.epoch ?? 0) } finally { applying = false }
  await ensureSavings() // older data has no savings account yet
}

// ---------- public ----------
let editSeq = 0
export function markDirty() {
  if (applying) return
  editSeq++
  const c = readCfg(); if (!c) return
  if (!c.dirty) writeCfg({ ...c, dirty: true })
  schedule(2500)
}

let timer: number | undefined
let running: Promise<void> | null = null
export function schedule(ms = 0) { window.clearTimeout(timer); timer = window.setTimeout(() => { void syncNow() }, ms) }

export function syncNow(): Promise<void> {
  if (!running) running = run().finally(() => { running = null })
  return running
}

async function run() {
  const c = readCfg()
  if (!c || !SYNC_URL) { set({ status: 'off' }); return }
  if (!navigator.onLine) { set({ status: 'offline' }); return }
  set({ status: 'syncing' })
  try {
    let cfg = c
    for (let attempt = 0; attempt < 3; attempt++) {
      const meta = await api('/v1/meta', cfg.id)
      if (meta.status !== 200) throw new Error('meta ' + meta.status)
      let pushNeeded = cfg.dirty
      if (meta.body.version > cfg.version) {
        const v = await api('/v1/vault', cfg.id)
        if (v.status !== 200 || !v.body.data) throw new Error('pull ' + v.status)
        const remote = await open(v.body.data, cfg.key)
        const decision = pullDecision(remote.epoch ?? 0, getEpoch(), cfg.dirty)
        if (decision === 'replace') await replaceLocal(remote)
        else if (decision === 'merge') { await replaceLocal(mergeSnapshots(remote, await exportAll())); pushNeeded = true }
        else pushNeeded = true // this phone restarted after the cloud copy: its data replaces the cloud
        cfg = { ...cfg, version: v.body.version }
        writeCfg(cfg)
      }
      if (!pushNeeded) break
      const seqAtPush = editSeq
      const put = await api('/v1/vault', cfg.id, { method: 'PUT', body: JSON.stringify({ baseVersion: cfg.version, data: await seal(await exportAll(), cfg.key) }) })
      if (put.status === 409) continue
      if (put.status !== 200) throw new Error('push ' + put.status)
      const changedSince = editSeq !== seqAtPush // edits made during upload go in the next round
      cfg = { ...cfg, version: put.body.version, dirty: changedSince }
      writeCfg(cfg)
      if (changedSince) schedule(1500)
      break
    }
    const now = Date.now()
    writeCfg({ ...(readCfg() ?? cfg), lastSync: now })
    set({ status: 'idle', lastSync: now, message: undefined })
  } catch (e) {
    set({ status: navigator.onLine ? 'error' : 'offline', message: e instanceof Error ? e.message : String(e) })
  }
}

/** Connect this phone to a vault. Returns whether the cloud already had data (and it was loaded). */
export async function connect(pass: string, opts: { useCloud: boolean }): Promise<'pulled' | 'pushed'> {
  const { id, key } = await derive(pass)
  const meta = await api('/v1/meta', id)
  if (meta.status !== 200) throw new Error('সার্ভারে পৌঁছানো যায়নি')
  if (meta.body.version > 0 && opts.useCloud) {
    const v = await api('/v1/vault', id)
    let remote: Snapshot
    try { remote = await open(v.body.data, key) } catch { throw new Error('পাসওয়ার্ড মিলছে না') }
    await replaceLocal(remote)
    writeCfg({ id, key, version: v.body.version, dirty: false })
    await syncNow()
    return 'pulled'
  }
  writeCfg({ id, key, version: meta.body.version, dirty: true })
  await syncNow()
  return 'pushed'
}

/** Checks whether the cloud already holds data for this passphrase, without changing anything. */
export async function probe(pass: string) {
  const { id } = await derive(pass)
  const meta = await api('/v1/meta', id)
  if (meta.status !== 200) throw new Error('সার্ভারে পৌঁছানো যায়নি')
  return { hasData: meta.body.version > 0, updatedAt: meta.body.updatedAt as number | null }
}

// ---------- earlier versions ----------
export interface Version { version: number; updatedAt: number; current?: boolean }

/** The cloud's current copy plus the older ones it keeps, newest first. */
export async function listVersions(): Promise<Version[]> {
  const c = readCfg(); if (!c) return []
  const [meta, list] = await Promise.all([api('/v1/meta', c.id), api('/v1/backups', c.id)])
  if (meta.status !== 200 || list.status !== 200) throw new Error('সার্ভারে পৌঁছানো যায়নি')
  const out: Version[] = []
  if (meta.body.version > 0) out.push({ version: meta.body.version, updatedAt: meta.body.updatedAt, current: true })
  for (const b of list.body.backups as Version[]) out.push(b)
  return out
}

export async function loadVersion(v: Version): Promise<Snapshot> {
  const c = readCfg(); if (!c) throw new Error('সিঙ্ক চালু নেই')
  const r = await api(v.current ? '/v1/vault' : `/v1/backups/${v.version}`, c.id)
  if (r.status !== 200 || !r.body.data) throw new Error('ভার্সনটা পাওয়া যায়নি')
  return open(r.body.data, c.key)
}

/**
 * Put an earlier state back on this phone and make it the cloud's copy. It gets a new restart number,
 * so every other phone replaces its data with it instead of merging (merging could bring the wrong
 * numbers back).
 */
export async function restoreSnapshot(snap: Snapshot) {
  const epoch = Math.max(getEpoch(), snap.epoch ?? 0, 1) + 1
  await replaceLocal({ ...snap, epoch })
  localStorage.setItem('taka-budget-restored', '1')
  const c = readCfg()
  if (c) { writeCfg({ ...c, dirty: true }); await syncNow() }
}

/** Whether this launch has heard from the cloud (used before doing anything one-time). */
export const syncedThisLaunch = () => state.status === 'idle' && (state.lastSync ?? 0) >= launchedAt
const launchedAt = Date.now()

export function disconnect() { writeCfg(null); set({ status: 'off', lastSync: undefined }) }

let started = false
export function startSync() {
  if (started) return
  started = true
  for (const t of TABLES) {
    const table = db.table(t)
    table.hook('creating', () => { markDirty() })
    table.hook('updating', () => { markDirty() })
    table.hook('deleting', () => { markDirty() })
  }
  const c = readCfg()
  if (c) set({ status: 'idle', lastSync: c.lastSync })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(300) })
  window.addEventListener('online', () => schedule(300))
  window.setInterval(() => { if (document.visibilityState === 'visible') schedule(0) }, 60_000)
  schedule(500)
}
