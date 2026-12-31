import type { Txn } from './db'
import type { DueBill } from './ledger'
import type { ItemSpec } from './ItemSheet'
import { BillsSheet, PaySheet } from './BillsSheet'
import SearchSheet, { type SearchScope } from './SearchSheet'
import ReportsSheet from './ReportsSheet'

/** Sheets opened on top of any page; each one is a step in the Back history (App keeps the stack). */
export type Ov =
  | { k: 'item'; spec: ItemSpec }
  | { k: 'bills' }
  | { k: 'pay'; bill: DueBill }
  | { k: 'search'; scope: SearchScope }
  | { k: 'reports' }

interface Props {
  ov: Ov; push: (o: Ov) => void; onClose: () => void; toast: (m: string, undo?: () => void) => void; onEdit: (t: Txn) => void
  bills: DueBill[]; onLoans: () => void; onInvest: () => void
}

export function Overlays({ ov, push, onClose, toast, onEdit, bills, onLoans, onInvest }: Props) {
  switch (ov.k) {
    case 'bills': return <BillsSheet bills={bills} onClose={onClose} onPay={b => push({ k: 'pay', bill: b })} onAdd={(planId, groupId) => push({ k: 'item', spec: { kind: 'line', planId, groupId, asBill: true } })} />
    case 'pay': return <PaySheet bill={ov.bill} onClose={onClose} toast={toast} />
    case 'search': return <SearchSheet scope={ov.scope} onClose={onClose} onEdit={onEdit} openItem={spec => push({ k: 'item', spec })} bills={bills} onLoans={onLoans} onInvest={onInvest} />
    case 'reports': return <ReportsSheet onClose={onClose} onEdit={onEdit} />
    default: return null
  }
}
