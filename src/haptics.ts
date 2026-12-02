// Short vibrations for touch feedback (Android). iPhone browsers ignore them silently.
const KEY = 'taka-haptics'
export const hapticsOn = () => localStorage.getItem(KEY) !== 'off'
export const setHaptics = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off')

const PATTERNS = {
  // Many Android phones skip pulses shorter than ~20 ms, so keep them at 20 ms or more.
  tick: 20,              // number pad, chips
  tap: 30,               // tabs, buttons
  success: [35, 70, 45], // saved
  warn: [60, 90, 60],    // delete, exit
} as const

export function haptic(kind: keyof typeof PATTERNS = 'tap') {
  if (!hapticsOn()) return
  try { navigator.vibrate?.(PATTERNS[kind] as number | number[]) } catch { /* not supported */ }
}
