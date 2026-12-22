import type { Session } from '../client'

/** Orders the reads and writes of each session: a request takes a ticket when it is sent, and its response may commit
 * only if no request sent after it has committed already. Send order is the only order a client knows. */
export interface SessionOrder {
  /** A ticket for a session request about to be sent. */
  take(sessionId: string): number
  /** Whether the response to `ticket` may commit; if so, it becomes the session's newest commit. */
  admit(sessionId: string, ticket: number): boolean
}

export function createSessionOrder(): SessionOrder {
  const sent = new Map<string, number>()
  const committed = new Map<string, number>()
  return {
    take(sessionId) {
      const ticket = (sent.get(sessionId) ?? 0) + 1
      sent.set(sessionId, ticket)
      return ticket
    },
    admit(sessionId, ticket) {
      if (ticket <= (committed.get(sessionId) ?? 0)) return false
      committed.set(sessionId, ticket)
      return true
    },
  }
}

/** The latest copy of each session, shared by every controller on one client, so a permission changed through
 * settings reaches the permission gate on the same session. */
export interface SessionStore {
  publish(session: Session): void
  current(sessionId: string): Session | null
  subscribe(listener: (session: Session) => void): () => void
  /** One order for every controller on the client, so a gate and each settings screen commit sessions in it. */
  readonly order: SessionOrder
}

export function createSessionStore(): SessionStore {
  const latest = new Map<string, Session>()
  const listeners = new Set<(session: Session) => void>()
  return {
    publish(session) {
      if (latest.get(session.sessionId) === session) return
      latest.set(session.sessionId, session)
      for (const l of listeners) l(session)
    },
    current: (sessionId) => latest.get(sessionId) ?? null,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    order: createSessionOrder(),
  }
}
