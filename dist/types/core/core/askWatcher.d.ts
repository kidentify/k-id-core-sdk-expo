import type { PermissionName } from '../catalog/permissions';
import { type Client, type KidError, type Session } from '../client';
import type { SessionStore } from './sessionStore';
import type { ChallengeKind, ParentCode } from './types';
/** A grownup ask waiting on an answer, emailed or shown as a code; `fail` once it failed, expired, or passed with
 * asked permissions still off. */
export type PendingAsk = {
    status: 'pending' | 'fail';
    challengeId: string;
    permissions: PermissionName[];
    challengeKind: ChallengeKind | null;
    parentCode: ParentCode | null;
    /** False while the ask is shown only as a code, so an email can still be sent for it. */
    emailed: boolean;
    /** Why the last email for this ask failed, while it still waits; null once one is sent or none failed. */
    sendError: KidError | null;
};
/** The kind of a settings challenge, from its server type; null while the type is unknown. */
export declare function settingsChallengeKindOf(type: string | undefined): ChallengeKind | null;
/** A re-read of the session: the session read, `'gone'` once k-ID no longer has it, or null when the read failed. */
export type SessionReread = Session | 'gone' | null;
export type AskWatcherOptions = {
    client: Client;
    sessions?: SessionStore;
    pollIntervalMs?: number;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
};
/** Watches each session's pending grownup ask until it is answered, so a grant reaches the session store whether or
 * not a settings screen is mounted. */
export interface AskWatcher {
    get(sessionId: string): PendingAsk | null;
    subscribe(listener: () => void): () => void;
    /** Watches `challengeId`, replacing the session's earlier ask; without a stream it polls after `delay` ms (one
     * poll interval by default). */
    watch(sessionId: string, challengeId: string, permissions: PermissionName[], delay?: number, challengeKind?: ChallengeKind | null, parentCode?: ParentCode | null, emailed?: boolean): void;
    clear(sessionId: string): void;
    /** Starts a new ask on the session and returns its generation: from then on, only the newest one owns the session's
     * ask, and an older call may return its result but changes nothing. */
    begin(sessionId: string): number;
    /** Whether `generation` is still the session's newest ask. */
    owns(sessionId: string, generation: number): boolean;
    /** Gets a new parent code for the session's ask, if it is still `challengeId`. One request runs per challenge: a
     * second call while it runs gets the same result, so an older response can never replace a newer code. */
    refreshParentCode(sessionId: string, challengeId: string): Promise<{
        ok: boolean;
        error?: KidError;
    }>;
    /** Records why an email for the session's ask failed, or null once one is sent, if it is still `challengeId`. */
    setSendError(sessionId: string, challengeId: string, error: KidError | null): void;
    /** Records that the session's ask was emailed, if it is still `challengeId` and pending; returns whether it was. */
    markEmailed(sessionId: string, challengeId: string): boolean;
    /** While attached, a granted ask is re-read through `reread`, so a mounted settings screen keeps its own read.
     * A failed re-read is retried; a gone session clears the ask. */
    attach(sessionId: string, reread: () => Promise<SessionReread>): () => void;
    start(): void;
    stop(): void;
}
export declare function createAskWatcher(options: AskWatcherOptions): AskWatcher;
//# sourceMappingURL=askWatcher.d.ts.map