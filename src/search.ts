/*
 * Search that forgives typos but doesn't show unrelated things.
 *  - every word typed must match somewhere (exact, start of a word, inside a word, or 1–2 letters off);
 *  - Bangla words also match when typed in English letters ("bajar" → বাজার);
 *  - numbers search amounts: exact first, then within 3% (marked as near); "1000-2000", ">500", "<500" work;
 *  - Bangla digits are understood (১২৩০ = 1230).
 */
const BN_DIGITS = '০১২৩৪৫৬৭৮৯'
export const latinDigits = (s: string) => s.replace(/[০-৯]/g, d => String(BN_DIGITS.indexOf(d)))

// rough Bangla → Latin, good enough to match how people type Bangla words in English
const MAP: Record<string, string> = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou',
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'c', 'ছ': 'ch', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n',
  'ট': 't', 'ঠ': 'th', 'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n',
  'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh', 'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h',
  'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't', 'ং': 'ng', 'ঃ': 'h', 'ঁ': '', '্': '', '়': '',
}
export function translit(s: string) { let o = ''; for (const ch of s.normalize('NFC')) o += MAP[ch] ?? ch; return o }
// latin spellings vary (c/ch, w/v/b, z/j, ee/i …): squash them before comparing
const squash = (s: string) => s.replace(/ch/g, 'c').replace(/sh/g, 's').replace(/kh/g, 'k').replace(/gh/g, 'g').replace(/jh/g, 'j').replace(/th/g, 't').replace(/dh/g, 'd').replace(/bh/g, 'b').replace(/ph/g, 'f')
  .replace(/[wv]/g, 'b').replace(/z/g, 'j').replace(/q/g, 'k').replace(/x/g, 'ks').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/y/g, 'i').replace(/(.)\1+/g, '$1')

const norm = (s: string) => latinDigits(s.normalize('NFC').toLowerCase()).replace(/[\u200c\u200d]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const words = (s: string) => norm(s).split(' ').filter(Boolean)
const hasBangla = (s: string) => /[\u0980-\u09FF]/.test(s)

function dist(a: string, b: string, max: number) {
  // optimal string alignment: insert, delete, replace, or swap two neighbouring letters = 1 step each
  if (Math.abs(a.length - b.length) > max) return max + 1
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    let best = Infinity
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
      best = Math.min(best, d[i][j])
    }
    if (best > max) return max + 1
  }
  return d[a.length][b.length]
}

/** How well one typed word matches one word of the text (0 = not at all). */
export function wordScore(q: string, w: string): number {
  if (!q || !w) return 0
  if (w === q) return 1
  if (w.startsWith(q)) return q.length >= 2 ? 0.9 : 0.5
  if (q.length >= 3 && w.includes(q)) return 0.75
  if (q.length >= 4) {
    const max = q.length >= 8 ? 2 : 1
    if (dist(q, w.slice(0, Math.max(q.length, Math.min(w.length, q.length + 1))), max) <= max) return 0.6
    if (dist(q, w, max) <= max) return 0.6
  }
  return 0
}

export interface Doc { id: string; text: string[]; amount?: number; date?: string }
export interface Query { words: string[]; amount?: { min: number; max: number; exact?: number } }

export function parseQuery(raw: string): Query {
  const s = latinDigits(raw).replace(/৳|tk|taka|টাকা/gi, ' ').replace(/(\d),(?=\d{2,3}\b)/g, '$1')
  let amount: Query['amount']
  const range = s.match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/)
  const gt = s.match(/[>≥]\s*(\d+(?:\.\d+)?)/), lt = s.match(/[<≤]\s*(\d+(?:\.\d+)?)/)
  let rest = s
  if (range) { amount = { min: +range[1] * 100, max: +range[2] * 100 }; rest = rest.replace(range[0], ' ') }
  else if (gt || lt) { amount = { min: gt ? +gt[1] * 100 : 0, max: lt ? +lt[1] * 100 : Infinity }; rest = rest.replace(gt?.[0] ?? '', ' ').replace(lt?.[0] ?? '', ' ') }
  else {
    const n = s.match(/(?:^|\s)(\d+(?:\.\d+)?)(?=\s|$)/)
    if (n && !/^\d{4}-\d{2}/.test(s.trim())) { const v = Math.round(+n[1] * 100); amount = { min: v * 0.97, max: v * 1.03, exact: v }; rest = rest.replace(n[1], ' ') }
  }
  return { words: words(rest), amount }
}

export interface Hit<T> { item: T; score: number; near?: boolean }

/** Rank docs for a query. Each typed word must match; amounts must fall in range. */
export function search<T extends Doc>(docs: T[], q: Query): Hit<T>[] {
  if (!q.words.length && !q.amount) return []
  const out: Hit<T>[] = []
  for (const d of docs) {
    let score = 0, near = false
    if (q.amount) {
      if (d.amount === undefined || d.amount < q.amount.min || d.amount > q.amount.max) continue
      if (q.amount.exact !== undefined) { if (d.amount === q.amount.exact) score += 3; else { near = true; score += 1.5 } } else score += 2
    }
    if (q.words.length) {
      const ws = d.text.flatMap(words)
      const lat = ws.filter(hasBangla).map(w => squash(translit(w)))
      let all = true
      for (const qw of q.words) {
        let best = 0
        for (const w of ws) best = Math.max(best, wordScore(qw, w))
        if (best < 1 && !hasBangla(qw)) { const sq = squash(qw); for (const w of lat) best = Math.max(best, wordScore(sq, w) * 0.95) }
        if (!best) { all = false; break }
        score += best
      }
      if (!all) continue
    }
    out.push({ item: d, score, near })
  }
  return out.sort((a, b) => b.score - a.score || (b.item.date ?? '').localeCompare(a.item.date ?? ''))
}
