// Short vibrations for touch feedback (Android). iPhone browsers ignore them silently.
const KEY = 'taka-haptics'
export const hapticsOn = () => localStorage.getItem(KEY) !== 'off'
export const setHaptics = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

const PATTERNS = {
  tick: 6,          // number pad, chips
  tap: 12,          // tabs, buttons
  success: [14, 50, 22], // saved
  warn: [30, 60, 30],    // delete, exit
} as const

export function haptic(kind: keyof typeof PATTERNS = 'tap') {
  if (!hapticsOn()) return
  try { navigator.vibrate?.(PATTERNS[kind] as number | number[]) } catch { /* not supported */ }
}
