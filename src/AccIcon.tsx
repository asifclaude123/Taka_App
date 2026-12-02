import { Banknote, CreditCard, Landmark, Smartphone } from 'lucide-react'
import type { Account } from './db'

export function AccIcon({ kind, size = 16 }: { kind: Account['kind']; size?: number }) {
  if (kind === 'mobile') return <Smartphone size={size} />
  if (kind === 'bank') return <Landmark size={size} />
  if (kind === 'card') return <CreditCard size={size} />
  return <Banknote size={size} />
}
