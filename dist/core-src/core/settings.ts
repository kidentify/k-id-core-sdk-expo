import type { PermissionName } from '../catalog/permissions'
import { KidError, toKidError, type Client, type Permission, type Session } from '../client'
import { type AskWatcher, createAskWatcher, type SessionReread, settingsChallengeKindOf } from './askWatcher'
import { createSessionOrder, type SessionStore } from './sessionStore'
import { parentCodeOf } from './parentCode'
import type { ChallengeKind, ParentCode } from './types'

/** The grownup-ask sub-flow: mint one settings challenge for a batch of permissions, email the grownup or show a code
 * for one who is with the player, poll to completion. `sending` = minting/emailing; `pending` = polling; `error` = the
 * player's own request failed and nothing was sent; `fail` = the challenge failed, expired, or passed with asked
 * permissions still off. Both are re-askable. */
export type SettingsChallengeStatus = 'idle' | 'sending' | 'pending' | 'error' | 'fail'

export type SettingsChallengeState = {
  status: SettingsChallengeStatus
  /** The permissions in the current ask, so a UI can mark those rows as waiting. */
  permissions: PermissionName[]
  challengeId: string | null
  /** What the challenge asks for: a grownup's approval, or the player's own age check. Null until known. */
  challengeKind: ChallengeKind | null
  /** While pending, what a grownup with the player needs to approve on their own phone; null when there is none. */
  parentCode: ParentCode | null
}

export type SettingsState = {
  session: Session | null
  isLoaded: boolean
  /** Why the session failed to load: a k-ID API error as is, and any other failure as `unavailable`. A UI shows an
   * error and offers `refresh()` to retry. */
  error: KidError | null
  challenge: SettingsChallengeState
  /** Whether the pending ask has been emailed, so a view stops offering to email it. */
  askEmailed: boolean
  /** Why the ask on screen failed to send, while it is still on screen; a view shows it instead of keeping its own
   * copy of a call's result. Null once a newer ask starts, the email goes or the ask ends. */
  askError: KidError | null
}

export type SettingsInputs = {
  sessionId: string
  /** Resume an in-flight settings challenge; persist it from `onChallenge` and pass it back. */
  challengeId?: string
}

export type SettingsOptions = {
  client: Client
  initial: SettingsInputs
  onChallenge?: (challengeId: string) => void
  sessions?: SessionStore
  /** The app-wide watcher that keeps polling an ask after this controller is destroyed; without one, the
   * controller polls its own asks only while started. */
  asks?: AskWatcher
  pollIntervalMs?: number
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

export interface SettingsController {
  getState(): SettingsState
  subscribe(listener: () => void): () => void
  /** Load the session (and resume a pending settings-challenge poll). Idempotent; call once after mount. */
  start(): void
  /** Enable or disable a player-managed permission (opt-in / opt-out). */
  change(name: PermissionName, enabled: boolean): Promise<{ ok: boolean; error?: KidError }>
  /** Request grownup approval for one or more guardian-managed permissions in a single request: mint one
   * settings challenge, email the grownup, then poll to completion. Omit `approverEmail` to email the linked one.
   * When the session has none (`session.hasApproverEmail === false`), omitting it shows a code a grownup with the
   * player can use instead; call it again with `approverEmail` to email the request too.
   *
   * A permission with a `verifiedAgeThreshold` needs the player's own age check instead. Without an email this
   * returns `invalid_request` when that check is needed; call it again with the player's own email. */
  upgrade(names: PermissionName[], approverEmail?: string): Promise<{ ok: boolean; error?: KidError }>
  /** Replace the pending ask's expired parent code with a new one for the same request. */
  refreshParentCode(): Promise<{ ok: boolean; error?: KidError }>
  /** Re-read the session (permissions change out of band). */
  refresh(): Promise<void>
  destroy(): void
}

const PLAYER_EMAIL_NEEDED = "The player's email is needed to verify their age."
const GROWNUP_EMAIL_NEEDED = "The grownup's email is needed to send the request."
const NO_PARENT_CODE = 'There is no code to replace.'

function samePermissions(a: PermissionName[], b: PermissionName[]): boolean {
  return a.length === b.length && a.every((name) => b.includes(name))
}

export function createSettingsController(options: SettingsOptions): SettingsController {
  const { client, initial, onChallenge } = options
  const asks =
    options.asks ??
    createAskWatcher({
      client,
      sessions: options.sessions,
      pollIntervalMs: options.pollIntervalMs,
      now: options.now,
      setTimer: options.setTimer,
      clearTimer: options.clearTimer,
    })
  const ownsAsks = !options.asks

  let started = false
  let resumed = false
  // Moves only with a committed session, so a read always asks about the newest one.
  let etag: string | null = null
  const order = options.sessions?.order ?? createSessionOrder()
  let rereading = false
  let rereadAgain = false
  let unsubscribeSessions: (() => void) | null = null
  let unsubscribeAsks: (() => void) | null = null
  let detachAsks: (() => void) | null = null
  // The ask while it is being sent, or once sending failed; after that the watcher holds it. It shows only while the
  // upgrade() that set it still owns the session's ask (`localGeneration`; null for the resumed ask before start).
  let local: SettingsChallengeState | null = initial.challengeId
    ? { status: 'pending', permissions: [], challengeId: initial.challengeId, challengeKind: null, parentCode: null }
    : null
  let localGeneration: number | null = null
  let localError: KidError | null = null

  let state: SettingsState = {
    session: null,
    isLoaded: false,
    error: null,
    challenge: challengeState(),
    askEmailed: askEmailed(),
    askError: askError(),
  }

  function shownLocal(): SettingsChallengeState | null {
    return local && (localGeneration === null || asks.owns(initial.sessionId, localGeneration)) ? local : null
  }
  function challengeState(): SettingsChallengeState {
    const shown = shownLocal()
    if (shown) return shown
    const ask = asks.get(initial.sessionId)
    if (ask) {
      return {
        status: ask.status,
        permissions: ask.permissions,
        challengeId: ask.challengeId,
        challengeKind: ask.challengeKind,
        parentCode: ask.status === 'pending' ? ask.parentCode : null,
      }
    }
    return { status: 'idle', permissions: [], challengeId: null, challengeKind: null, parentCode: null }
  }

  const listeners = new Set<() => void>()
  function emit() {
    for (const l of listeners) l()
  }
  function commit(patch: Partial<SettingsState>) {
    const prev = state.session
    state = { ...state, ...patch }
    dropSatisfiedFailure()
    emit()
    if (state.session && state.session !== prev) options.sessions?.publish(state.session)
  }
  // Once every permission a failure asked for is on, it is dropped, so switching one off later does not bring the old
  // failure back. Runs before the emit so listeners never see the dropped failure.
  function dropSatisfiedFailure() {
    if (!state.session) return
    const on = new Set(state.session.permissions.filter((p) => p.enabled).map((p) => p.name))
    const satisfied = (names: PermissionName[]) => names.length > 0 && names.every((name) => on.has(name))
    if (local?.status === 'error' && satisfied(local.permissions)) {
      local = null
      localGeneration = null
      localError = null
      state = { ...state, challenge: challengeState(), askEmailed: askEmailed(), askError: askError() }
    }
    const ask = asks.get(initial.sessionId)
    if (ask?.status === 'fail' && satisfied(ask.permissions)) asks.clear(initial.sessionId)
  }
  function adoptSession(session: Session) {
    if (session === state.session || session.sessionId !== initial.sessionId) return
    etag = null
    commit({ session, isLoaded: true, error: null })
  }
  // A restarted controller missed what was published while it was stopped.
  function catchUpSession() {
    const cached = state.session ? options.sessions?.current(initial.sessionId) : null
    if (cached) adoptSession(cached)
  }
  function askEmailed(): boolean {
    const ask = shownLocal() ? null : asks.get(initial.sessionId)
    return ask?.status === 'pending' && ask.emailed
  }
  function askError(): KidError | null {
    const shown = shownLocal()
    if (shown) return shown.status === 'error' ? localError : null
    const ask = asks.get(initial.sessionId)
    return ask?.status === 'pending' ? ask.sendError : null
  }
  function syncChallenge() {
    commit({ challenge: challengeState(), askEmailed: askEmailed(), askError: askError() })
  }
  function setLocal(generation: number, next: SettingsChallengeState | null, error: KidError | null = null) {
    local = next
    localGeneration = generation
    localError = error
    syncChallenge()
  }

  // A session response commits only if no request sent after it has committed (one order per client, in the session
  // store). A dropped one may still hold a write the newer read missed, so the session is read once more. Returns
  // whether it committed.
  function commitSession(ticket: number, session: Session, nextEtag: string | null): boolean {
    if (!order.admit(initial.sessionId, ticket)) {
      void readAgain()
      return false
    }
    etag = nextEtag
    commit({ session, isLoaded: true, error: null })
    return true
  }
  async function readAgain() {
    if (rereading) {
      rereadAgain = true
      return
    }
    rereading = true
    try {
      do {
        rereadAgain = false
        await loadSession()
      } while (rereadAgain)
    } finally {
      rereading = false
    }
  }

  // Answers with the session as committed: a dropped response answers with the committed copy, never itself.
  async function loadSession(): Promise<SessionReread> {
    const ticket = order.take(initial.sessionId)
    try {
      const read = await client.sessionGet(initial.sessionId, etag ?? undefined)
      if (read.notModified) return state.session
      // sessionGet returns a null session for a not_found sessionId (deliberate for the age gate, where a
      // stale id is a normal resume). Here sessionId is a required input, so a missing session is a failure.
      if (!read.session) {
        commit({ error: read.notFound ?? toKidError(undefined) })
        return 'gone'
      }
      return commitSession(ticket, read.session, read.etag) ? read.session : state.session
    } catch (e) {
      console.error('[k-ID] could not load the session', e)
      commit({ error: toKidError(e) })
      return null
    }
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    start() {
      if (started) return
      started = true
      unsubscribeSessions ??= options.sessions?.subscribe(adoptSession) ?? null
      catchUpSession()
      unsubscribeAsks ??= asks.subscribe(syncChallenge)
      detachAsks ??= asks.attach(initial.sessionId, loadSession)
      if (ownsAsks) asks.start()
      void loadSession()
      if (!resumed) {
        resumed = true
        if (initial.challengeId && !asks.get(initial.sessionId)) {
          asks.watch(initial.sessionId, initial.challengeId, [], 0)
        }
        local = null
        localGeneration = null
      }
      syncChallenge()
    },
    async change(name, enabled) {
      const ticket = order.take(initial.sessionId)
      const res = await client.sessionChange(initial.sessionId, name, enabled)
      if (!res.ok) return { ok: false, error: res.error }
      commitSession(ticket, res.session, null)
      return { ok: true }
    },
    async upgrade(names, approverEmail) {
      const sessionId = initial.sessionId
      // This call owns the session's ask until a newer upgrade() starts. After every await, a call that no longer
      // owns it still returns its result, but changes nothing.
      const generation = asks.begin(sessionId)
      const owns = () => asks.owns(sessionId, generation)
      const shown = asks.get(sessionId)
      // An email for the ask already shown as a code goes to that same challenge, so the code stays valid: to the
      // given grownup, or with none given, to the linked one.
      const emailTo = approverEmail || state.session?.hasApproverEmail !== false
      if (emailTo && shown?.status === 'pending' && !shown.emailed && samePermissions(shown.permissions, names)) {
        asks.setSendError(sessionId, shown.challengeId, null)
        const sent = await client
          .challengeSendEmail(shown.challengeId, approverEmail || undefined)
          .catch((e: unknown): { ok: false; error: KidError } => ({ ok: false, error: toKidError(e) }))
        if (!sent.ok) {
          console.error('[k-ID] could not send the challenge email', sent.error)
          // An email typed for this ask is sent from the form that shows its own failure; the ask itself keeps
          // the failure of an email to the linked grownup, which has no form.
          if (owns() && !approverEmail) asks.setSendError(sessionId, shown.challengeId, sent.error)
          return { ok: false, error: sent.error }
        }
        // The ask may have a newer code, or have ended, by now: mark only the ask still waiting, as it stands.
        if (owns() && asks.markEmailed(sessionId, shown.challengeId)) onChallenge?.(shown.challengeId)
        return { ok: true }
      }
      asks.clear(sessionId)
      setLocal(generation, {
        status: 'sending',
        permissions: names,
        challengeId: null,
        challengeKind: null,
        parentCode: null,
      })
      let challengeKind: ChallengeKind | null = null
      const fail = (challengeId: string | null, error: KidError) => {
        if (owns())
          setLocal(
            generation,
            { status: 'error', permissions: names, challengeId, challengeKind, parentCode: null },
            error,
          )
        return { ok: false, error }
      }
      const watch = (
        challengeId: string,
        parentCode: ParentCode | null,
        emailed: boolean,
        sendError: KidError | null,
      ) => {
        if (!owns()) return
        local = null
        asks.watch(sessionId, challengeId, names, undefined, challengeKind, parentCode, emailed)
        if (sendError) asks.setSendError(sessionId, challengeId, sendError)
      }
      try {
        const { challenge } = await client.sessionUpgrade(sessionId, names)
        if (!challenge) {
          await loadSession()
          if (owns()) setLocal(generation, null)
          return { ok: true }
        }
        challengeKind = settingsChallengeKindOf(challenge.type)
        // Nothing is sent without the player's email; the next call asks again, and this challenge just expires.
        if (challengeKind === 'ageAssurance' && !approverEmail) {
          return fail(null, new KidError(0, 'invalid_request', PLAYER_EMAIL_NEEDED, undefined))
        }
        const parentCode = challengeKind === 'parentalConsent' ? parentCodeOf(challenge) : null
        if (!approverEmail && state.session?.hasApproverEmail === false) {
          if (!parentCode) return fail(null, new KidError(0, 'invalid_request', GROWNUP_EMAIL_NEEDED, undefined))
          // Not reported to onChallenge: only an emailed ask is resumable.
          watch(challenge.challengeId, parentCode, false, null)
          return { ok: true }
        }
        const sent = await client.challengeSendEmail(challenge.challengeId, approverEmail)
        if (!sent.ok) {
          // With a code the ask stays up; asking again with the same permissions retries the email.
          if (parentCode) watch(challenge.challengeId, parentCode, false, sent.error)
          else fail(challenge.challengeId, sent.error)
          return { ok: false, error: sent.error }
        }
        // Reported only after the email is sent, so a resume never picks up an un-emailed challenge.
        if (owns()) onChallenge?.(challenge.challengeId)
        watch(challenge.challengeId, parentCode, true, null)
        return { ok: true }
      } catch (e) {
        console.error('[k-ID] could not start the settings challenge', e)
        return fail(null, toKidError(e))
      }
    },
    refreshParentCode() {
      const ask = asks.get(initial.sessionId)
      if (!ask?.parentCode || ask.status !== 'pending') {
        return Promise.resolve({ ok: false, error: new KidError(0, 'invalid_request', NO_PARENT_CODE, undefined) })
      }
      return asks.refreshParentCode(initial.sessionId, ask.challengeId)
    },
    async refresh() {
      await loadSession()
    },
    destroy() {
      if (ownsAsks) asks.stop()
      detachAsks?.()
      detachAsks = null
      unsubscribeAsks?.()
      unsubscribeAsks = null
      unsubscribeSessions?.()
      unsubscribeSessions = null
      started = false
    },
  }
}

export type { Permission }
