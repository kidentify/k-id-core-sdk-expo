import { encode } from 'uqr'

import type { ChallengeOtp } from '../client'
import type { ParentCode } from './types'

export function parentCodeOf(challenge: ChallengeOtp): ParentCode | null {
  const { oneTimePassword: code, url } = challenge
  if (!code || !url) return null
  let website: string
  try {
    website = new URL(url).host
  } catch {
    return null
  }
  return { code, url, website, expiresAt: challenge.otpExpiresAt ?? null }
}

/** The QR code's dark modules, row by row, with no quiet zone. */
export function qrModules(url: string): boolean[][] {
  return encode(url, { ecc: 'M', border: 0 }).data
}
