import { useEffect, useState } from 'react'

import type { ParentCode } from '../core/types'

// setTimeout runs at once past this delay.
const MAX_TIMEOUT_MS = 2 ** 31 - 1

/** Whether the parent code has passed its `expiresAt`, updating when it does. */
export function useParentCodeExpired(parentCode: ParentCode | null): boolean {
  const expiresAt = parentCode?.expiresAt ? Date.parse(parentCode.expiresAt) : Number.NaN
  const [expired, setExpired] = useState(() => Date.now() >= expiresAt)
  useEffect(() => {
    const remaining = expiresAt - Date.now()
    setExpired(remaining <= 0)
    if (!(remaining > 0)) return
    const timer = setTimeout(() => setExpired(true), Math.min(remaining, MAX_TIMEOUT_MS))
    return () => clearTimeout(timer)
  }, [expiresAt])
  return expired
}
