/*
 * Small calculator for the amount keypad: numbers joined by + − × ÷, worked out with the usual order
 * (× and ÷ before + and −). Works in paisa so ৳0.10 + ৳0.20 is exactly ৳0.30.
 */
export const OPS = ['+', '−', '×', '÷'] as const
const isOp = (c: string) => (OPS as readonly string[]).includes(c)

export const hasOp = (expr: string) => [...expr].some(isOp)

/** The value of the expression in paisa, or null if it can't be worked out (e.g. ÷ 0). */
export function evaluate(expr: string): number | null {
  const s = expr.replace(/[+−×÷]$/, '') // a trailing operator is ignored while typing
  if (!s) return 0
  const nums: number[] = []
  const ops: string[] = []
  let cur = ''
  for (const c of s) {
    if (isOp(c)) { if (cur === '' || cur === '.') return null; nums.push(Number(cur)); ops.push(c); cur = '' }
    else cur += c
  }
  if (cur === '' || cur === '.') return null
  nums.push(Number(cur))
  if (nums.some(n => !Number.isFinite(n))) return null
  // × and ÷ first, on rupee values; then + and −
  const terms: number[] = [nums[0]]
  const addOps: string[] = []
  for (let i = 0; i < ops.length; i++) {
    const n = nums[i + 1]
    if (ops[i] === '×') terms[terms.length - 1] *= n
    else if (ops[i] === '÷') { if (n === 0) return null; terms[terms.length - 1] /= n }
    else { addOps.push(ops[i]); terms.push(n) }
  }
  let total = Math.round(terms[0] * 100)
  for (let i = 0; i < addOps.length; i++) total += (addOps[i] === '+' ? 1 : -1) * Math.round(terms[i + 1] * 100)
  return total
}

/** Apply one key press to the expression. Returns the new expression (unchanged if the key isn't allowed). */
export function pressKey(expr: string, k: string): string {
  if (k === 'del') return expr.slice(0, -1)
  if (k === 'clear') return ''
  const last = expr.slice(-1)
  if (isOp(k)) {
    if (!expr || expr === '.') return expr          // nothing to work on yet
    if (isOp(last)) return expr.slice(0, -1) + k    // change the operator
    if (expr.length >= 40) return expr
    return expr + k
  }
  const curNum = expr.split(/[+−×÷]/).pop() ?? ''
  if (k === '.') { if (curNum.includes('.')) return expr; return expr + (curNum === '' ? '0.' : '.') }
  if (curNum.includes('.') && curNum.split('.')[1].length >= 2) return expr
  if (curNum.replace('.', '').length >= 9) return expr
  if (curNum === '0') return expr.slice(0, -1) + k  // no leading zeros
  return expr + k
}
