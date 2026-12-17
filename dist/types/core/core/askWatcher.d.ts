import type { PermissionName } from '../catalog/permissions';
import type { Client, Session } from '../client';
import type { SessionStore } from './sessionStore';
import type { ChallengeKind } from './types';
/** A grownup ask that was emailed and is waiting on an answer; `fail` once it failed, expired, or passed with asked
 * permissions still off. */
export type PendingAsk = {
    status: 'pending' | 'fail';
    challengeId: string;
    permissions: PermissionName[];
    challengeKind: ChallengeKind | null;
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
    watch(sessionId: string, challengeId: string, permissions: PermissionName[], delay?: number, challengeKind?: ChallengeKind | null): void;
    clear(sessionId: string): void;
    /** While attached, a granted ask is re-read through `reread`, so a mounted settings screen keeps its own read.
     * A failed re-read is retried; a gone session clears the ask. */
    attach(sessionId: string, reread: () => Promise<SessionReread>): () => void;
    start(): void;
    stop(): void;
}
export declare function createAskWatcher(options: AskWatcherOptions): AskWatcher;
//# sourceMappingURL=askWatcher.d.ts.map