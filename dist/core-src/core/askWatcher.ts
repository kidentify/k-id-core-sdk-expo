import type { PermissionName } from '../catalog/permissions'
import { toKidError, type ChallengeStatus, type Client, type KidError, type Session } from '../client'
import { createChallengeWatch, type ChallengeWatch } from './challengeStream'
import { parentCodeOf } from './parentCode'
import type { SessionStore } from './sessionStore'
import type { ChallengeKind, ParentCode } from './types'

const MIN_POLL_INTERVAL_MS = 30000
const MAX_POLL_BACKOFF_MS = 300000

/** A grownup ask waiting on an answer, emailed or shown as a code; `fail` once it failed, expired, or passed with
 * asked permissions still off. */
export type PendingAsk = {
  status: 'pending' | 'fail'
  challengeId: string
  permissions: PermissionName[]
  challengeKind: ChallengeKind | null
  parentCode: ParentCode | null
  /** False while the ask is shown only as a code, so an email can still be sent for it. */
  emailed: boolean
  /** Why the last email for this ask failed, while it still waits; null once one is sent or none failed. */
  sendError: KidError | null
}

/** The kind of a settings challenge, from its server type; null while the type is unknown. */
export function settingsChallengeKindOf(type: string | undefined): ChallengeKind | null {
  if (!type) return null
  if (type === 'CHALLENGE_SESSION_UPGRADE_BY_AGE_ASSURANCE') return 'ageAssurance'
  if (type === 'CHALLENGE_SESSION_UPGRADE' || type.includes('PARENTAL_CONSENT')) return 'parentalConsent'
  return null
}

/** A re-read of the session: the session read, `'gone'` once k-ID no longer has it, or null when the read failed. */
export type SessionReread = Session | 'gone' | null

export type AskWatcherOptions = {
  client: Client
  sessions?: SessionStore
  pollIntervalMs?: number
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

/** Watches each session's pending grownup ask until it is answered, so a grant reaches the session store whether or
 * not a settings screen is mounted. */
export interface AskWatcher {
  get(sessionId: string): PendingAsk | null
  subscribe(listener: () => void): () => void
  /** Watches `challengeId`, replacing the session's earlier ask; without a stream it polls after `delay` ms (one
   * poll interval by default). */
  watch(
    sessionId: string,
    challengeId: string,
    permissions: PermissionName[],
    delay?: number,
    challengeKind?: ChallengeKind | null,
    parentCode?: ParentCode | null,
    emailed?: boolean,
  ): void
  clear(sessionId: string): void
  /** Starts a new ask on the session and returns its generation: from then on, only the newest one owns the session's
   * ask, and an older call may return its result but changes nothing. */
  begin(sessionId: string): number
  /** Whether `generation` is still the session's newest ask. */
  owns(sessionId: string, generation: number): boolean
  /** Gets a new parent code for the session's ask, if it is still `challengeId`. One request runs per challenge: a
   * second call while it runs gets the same result, so an older response can never replace a newer code. */
  refreshParentCode(sessionId: string, challengeId: string): Promise<{ ok: boolean; error?: KidError }>
  /** Records why an email for the session's ask failed, or null once one is sent, if it is still `challengeId`. */
  setSendError(sessionId: string, challengeId: string, error: KidError | null): void
  /** Records that the session's ask was emailed, if it is still `challengeId` and pending; returns whether it was. */
  markEmailed(sessionId: string, challengeId: string): boolean
  /** While attached, a granted ask is re-read through `reread`, so a mounted settings screen keeps its own read.
   * A failed re-read is retried; a gone session clears the ask. */
  attach(sessionId: string, reread: () => Promise<SessionReread>): () => void
  start(): void
  stop(): void
}

type Polling = { backoff: number; timer: unknown; inFlight: boolean; granted: boolean; stream: ChallengeWatch }

export function createAskWatcher(options: AskWatcherOptions): AskWatcher {
  const { client } = options
  const now = options.now ?? (() => Date.now())
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))
  const interval = Math.max(MIN_POLL_INTERVAL_MS, options.pollIntervalMs ?? MIN_POLL_INTERVAL_MS)

  let started = false
  const asks = new Map<string, PendingAsk>()
  const polling = new Map<string, Polling>()
  const rereads = new Map<string, () => Promise<SessionReread>>()
  const streamed = new Map<string, string>()
  const fallbackDelays = new Map<string, number>()
  const generations = new Map<string, number>()
  const refreshing = new Map<string, Promise<{ ok: boolean; error?: KidError }>>()

  const listeners = new Set<() => void>()
  function emit() {
    for (const l of listeners) l()
  }
  function update(sessionId: string, patch: Partial<PendingAsk>) {
    const ask = asks.get(sessionId)
    if (!ask) return
    asks.set(sessionId, { ...ask, ...patch })
    emit()
  }
  function pollingFor(sessionId: string): Polling {
    let p = polling.get(sessionId)
    if (!p) {
      p = {
        backoff: interval,
        timer: null,
        inFlight: false,
        granted: false,
        stream: createChallengeWatch({
          client,
          now,
          onStatus: (status) => handleStatus(sessionId, streamed.get(sessionId) ?? '', status),
          onFallback: () => schedule(sessionId, fallbackDelays.get(sessionId) ?? interval),
        }),
      }
      polling.set(sessionId, p)
    }
    return p
  }

  function stopTimer(p: Polling) {
    if (p.timer !== null) {
      clearTimer(p.timer)
      p.timer = null
    }
  }
  function schedule(sessionId: string, delay: number) {
    if (!started) return
    const p = pollingFor(sessionId)
    stopTimer(p)
    p.timer = setTimer(() => void poll(sessionId), delay)
  }
  function watchAsk(sessionId: string, delay: number) {
    const ask = asks.get(sessionId)
    if (!started || !ask || ask.status !== 'pending') return
    fallbackDelays.set(sessionId, delay)
    streamed.set(sessionId, ask.challengeId)
    if (!pollingFor(sessionId).stream.start(ask.challengeId)) schedule(sessionId, delay)
  }
  // A poll or stream result for an ask the session has since replaced is dropped, so it never lands on the new one.
  const isCurrent = (sessionId: string, challengeId: string) => asks.get(sessionId)?.challengeId === challengeId

  async function reread(sessionId: string): Promise<SessionReread> {
    const attached = rereads.get(sessionId)
    if (attached) return attached()
    const store = options.sessions
    try {
      // In the store's order: a response older than one already committed is dropped, then read once more, since
      // the dropped one may hold the grant the newer read missed. A read dropped both times answers with the
      // committed session, which a request sent after it brought in; never with the dropped read.
      for (let attempt = 0; attempt < 2; attempt++) {
        const ticket = store?.order.take(sessionId) ?? 0
        const read = await client.sessionGet(sessionId)
        if (!read.session) return 'gone'
        if (!store) return read.session
        if (store.order.admit(sessionId, ticket)) {
          store.publish(read.session)
          return read.session
        }
      }
      return store?.current(sessionId) ?? null
    } catch (e) {
      console.error('[k-ID] could not load the session', e)
      return null
    }
  }

  // The grant only counts once the granted session reached the store, so a failed read is retried, not dropped.
  // A PASS can still leave asked permissions off (the grownup switched them off); those settle as fail.
  async function finishGranted(sessionId: string, challengeId: string, p: Polling) {
    p.granted = true
    const session = await reread(sessionId)
    if (!isCurrent(sessionId, challengeId)) return
    if (!session) {
      p.backoff = Math.min(p.backoff * 2, MAX_POLL_BACKOFF_MS)
      schedule(sessionId, p.backoff)
      return
    }
    p.granted = false
    if (session === 'gone') {
      asks.delete(sessionId)
      emit()
      return
    }
    const enabled = new Set(session.permissions.filter((x) => x.enabled).map((x) => x.name))
    const stillOff = asks.get(sessionId)?.permissions.filter((name) => !enabled.has(name)) ?? []
    if (stillOff.length > 0) {
      update(sessionId, { status: 'fail', permissions: stillOff })
      return
    }
    asks.delete(sessionId)
    emit()
  }

  async function handleStatus(sessionId: string, challengeId: string, status: ChallengeStatus): Promise<boolean> {
    const ask = asks.get(sessionId)
    if (!ask || ask.challengeId !== challengeId || ask.status !== 'pending') return false
    const p = pollingFor(sessionId)
    p.backoff = interval
    if (ask.permissions.length === 0 && status.permissions?.length) {
      update(sessionId, { permissions: status.permissions })
    }
    const challengeKind = settingsChallengeKindOf(status.type)
    if (challengeKind && challengeKind !== ask.challengeKind) update(sessionId, { challengeKind })
    if (status.status === 'PASS') {
      await finishGranted(sessionId, challengeId, p)
      return false
    }
    if (status.status === 'FAIL' || (status.expiresAt && now() > Date.parse(status.expiresAt))) {
      update(sessionId, { status: 'fail' })
      return false
    }
    return true
  }

  async function poll(sessionId: string) {
    const p = pollingFor(sessionId)
    p.timer = null
    p.inFlight = true
    try {
      await pollOnce(sessionId, p)
    } finally {
      p.inFlight = false
    }
  }

  async function pollOnce(sessionId: string, p: Polling) {
    const ask = asks.get(sessionId)
    if (!ask || ask.status !== 'pending') return
    if (p.granted) return finishGranted(sessionId, ask.challengeId, p)
    try {
      const status = await client.challengeGetStatus(ask.challengeId)
      if (await handleStatus(sessionId, ask.challengeId, status)) schedule(sessionId, interval)
    } catch (e) {
      console.error("[k-ID] could not check for the grownup's answer; will retry", e)
      if (!isCurrent(sessionId, ask.challengeId)) return
      p.backoff = Math.min(p.backoff * 2, MAX_POLL_BACKOFF_MS)
      schedule(sessionId, p.backoff)
    }
  }

  return {
    get: (sessionId) => asks.get(sessionId) ?? null,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    watch(sessionId, challengeId, permissions, delay, challengeKind = null, parentCode = null, emailed = true) {
      asks.set(sessionId, {
        status: 'pending',
        challengeId,
        permissions,
        challengeKind,
        parentCode,
        emailed,
        sendError: null,
      })
      const p = pollingFor(sessionId)
      p.backoff = interval
      p.granted = false
      stopTimer(p)
      emit()
      watchAsk(sessionId, delay ?? interval)
    },
    begin(sessionId) {
      const generation = (generations.get(sessionId) ?? 0) + 1
      generations.set(sessionId, generation)
      emit()
      return generation
    },
    owns: (sessionId, generation) => generations.get(sessionId) === generation,
    refreshParentCode(sessionId, challengeId) {
      const running = refreshing.get(challengeId)
      if (running) return running
      const refresh = (async (): Promise<{ ok: boolean; error?: KidError }> => {
        const res = await client
          .challengeGenerateOtp(challengeId)
          .catch((e: unknown): { ok: false; error: KidError } => ({ ok: false, error: toKidError(e) }))
        if (!res.ok) {
          console.error('[k-ID] could not get a new parent code', res.error)
          return res
        }
        const parentCode = parentCodeOf(res.otp)
        if (parentCode && asks.get(sessionId)?.challengeId === challengeId) update(sessionId, { parentCode })
        return { ok: true }
      })().finally(() => refreshing.delete(challengeId))
      refreshing.set(challengeId, refresh)
      return refresh
    },
    setSendError(sessionId, challengeId, sendError) {
      if (asks.get(sessionId)?.challengeId === challengeId) update(sessionId, { sendError })
    },
    markEmailed(sessionId, challengeId) {
      const ask = asks.get(sessionId)
      if (ask?.challengeId !== challengeId || ask.status !== 'pending') return false
      update(sessionId, { emailed: true, sendError: null })
      return true
    },
    clear(sessionId) {
      const p = polling.get(sessionId)
      if (p) {
        stopTimer(p)
        p.stream.stop()
      }
      if (asks.delete(sessionId)) emit()
    },
    attach(sessionId, fn) {
      rereads.set(sessionId, fn)
      return () => {
        if (rereads.get(sessionId) === fn) rereads.delete(sessionId)
      }
    },
    start() {
      if (started) return
      started = true
      for (const sessionId of asks.keys()) {
        const p = pollingFor(sessionId)
        if (!p.inFlight && !p.stream.active) watchAsk(sessionId, 0)
      }
    },
    stop() {
      for (const p of polling.values()) {
        stopTimer(p)
        p.stream.stop()
      }
      started = false
    },
  }
}
