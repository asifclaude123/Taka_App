import { describe, expect, it } from 'vitest'
import { evaluate, pressKey } from '../src/calc'
const type = (keys: string[]) => keys.reduce(pressKey, '')
describe('calculator', () => {
  it('adds a day of fares', () => expect(evaluate('20+35+120+15')).toBe(19000))
  it('× and ÷ before + and −', () => {
    expect(evaluate('100+20×3')).toBe(16000)
    expect(evaluate('500−300÷3')).toBe(40000)
  })
  it('exact paisa', () => expect(evaluate('0.1+0.2')).toBe(30))
  it('division rounds to paisa', () => expect(evaluate('100÷3')).toBe(3333))
  it('÷0 and broken input give null', () => { expect(evaluate('5÷0')).toBeNull(); expect(evaluate('.+2')).toBeNull() })
  it('trailing operator ignored', () => expect(evaluate('50+')).toBe(5000))
  it('plain number', () => { expect(evaluate('1250.5')).toBe(125050); expect(evaluate('')).toBe(0) })
  it('negative result stays negative', () => expect(evaluate('10−50')).toBe(-4000))
  it('keys: operator replace, no double dot, 2 decimals, no leading op', () => {
    expect(type(['+', '1', '+', '−', '2'])).toBe('1−2')
    expect(type(['1', '.', '.', '5', '5', '5'])).toBe('1.55')
    expect(type(['1', '+', '.', '5'])).toBe('1+0.5')
    expect(type(['0', '0', '7'])).toBe('7')
    expect(type(['9', '+', '0', '3'])).toBe('9+3')
  })
})
