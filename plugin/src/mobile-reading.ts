import { sub2apiScript, type Account } from './protocol.ts'
import type { Reading } from './balance.ts'
import { statusLine } from './usage.ts'

export function mobileReading(account: Account, reading: Reading) {
  const fields = reading.fields
  const preset = account.script === sub2apiScript
  const used = preset ? fields?.used : fields?.weeklyUsed
  const limit = preset ? fields?.total : fields?.weeklyLimit
  const currency = fields?.unit?.toUpperCase().replace(/^\$$/, 'USD')
  const moneyUnit = currency && /^[A-Z]{3}$/.test(currency) ? currency : undefined
  const balance = reading.balance ?? (fields?.balance !== undefined && moneyUnit
    ? { amount: fields.balance, currency: moneyUnit } : undefined)
  return {
    id: account.id,
    label: statusLine(account.name, 32) || `账号 ${account.slot}`,
    status: reading.stale ? 'stale' : reading.tone === 'warning'
      ? 'failed' : reading.updatedAt ? 'ok' : 'pending',
    ...(reading.checkedAt !== undefined && { checkedAt: reading.checkedAt }),
    ...(balance && { balance }),
    ...((used !== undefined || limit !== undefined) && {
      weekly: { used, limit, ...(moneyUnit && { currency: moneyUnit }) }
    })
  }
}
