import { describe, expect, it } from 'vitest'
import { parseQuery, search, translit, wordScore } from '../src/search'
const docs = [
  { id: 'a', text: ['বাজার', 'Home · Cash', 'মাছ আর সবজি'], amount: 123000, date: '2027-01-03' },
  { id: 'b', text: ['Google Drive', 'Self · bKash'], amount: 13000, date: '2027-01-05' },
  { id: 'c', text: ['যাতায়াত', 'Self · Cash', 'রিকশা'], amount: 12500, date: '2027-01-06' },
  { id: 'd', text: ['বিদ্যুৎ', 'Home · City Bank'], amount: 125000, date: '2027-01-04' },
  { id: 'e', text: ['Claude', 'Self · City Bank', 'subscription'], amount: 220000, date: '2027-01-02' },
]
const ids = (q: string) => search(docs, parseQuery(q)).map(h => h.item.id)
describe('search', () => {
  it('finds an exact amount first, then near ones', () => {
    const r = search(docs, parseQuery('1230'))
    expect(r[0].item.id).toBe('a'); expect(r[0].near).toBe(false)
    expect(r.map(h => h.item.id)).toEqual(['a', 'd']) // 1250 is within 3%, 125 and 130 are not
    expect(r[1].near).toBe(true)
  })
  it('understands commas, ৳ and Bangla digits', () => { expect(ids('৳1,230')[0]).toBe('a'); expect(ids('১২৩০')[0]).toBe('a') })
  it('ranges', () => { expect(ids('100-200').sort()).toEqual(['b', 'c']); expect(ids('>2000')).toEqual(['e']); expect(ids('<126').sort()).toEqual(['c']) })
  it('words: typo tolerant but not loose', () => {
    expect(ids('googel')).toEqual(['b'])
    expect(ids('claud')).toEqual(['e'])
    expect(ids('drive')).toEqual(['b'])
    expect(ids('xyz')).toEqual([])
    expect(ids('cat')).toEqual([])
  })
  it('all words must match', () => { expect(ids('city claude')).toEqual(['e']); expect(ids('city bazar')).toEqual([]) })
  it('Bangla typed in English letters', () => { expect(ids('bajar')).toEqual(['a']); expect(ids('bazar')).toEqual(['a']); expect(ids('riksha')).toEqual(['c']) })
  it('Bangla words and parts', () => { expect(ids('সবজি')).toEqual(['a']); expect(ids('যাতা')).toEqual(['c']) })
  it('words + amount together', () => expect(ids('self 130')).toEqual(['b']))
  it('helpers', () => { expect(translit('বাজার')).toBe('bajar'); expect(wordScore('ab', 'xyz')).toBe(0) })
})
