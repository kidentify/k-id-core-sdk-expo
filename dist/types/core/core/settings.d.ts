import type { PermissionName } from '../catalog/permissions';
import { KidError, type Client, type Permission, type Session } from '../client';
import { type AskWatcher } from './askWatcher';
import { type SessionStore } from './sessionStore';
import type { ChallengeKind, ParentCode } from './types';
/** The grownup-ask sub-flow: mint one settings challenge for a batch of permissions, email the grownup or show a code
 * for one who is with the player, poll to completion. `sending` = minting/emailing; `pending` = polling; `error` = the
 * player's own request failed and nothing was sent; `fail` = the challenge failed, expired, or passed with asked
 * permissions still off. Both are re-askable. */
export type SettingsChallengeStatus = 'idle' | 'sending' | 'pending' | 'error' | 'fail';
export type SettingsChallengeState = {
    status: SettingsChallengeStatus;
    /** The permissions in the current ask, so a UI can mark those rows as waiting. */
    permissions: PermissionName[];
    challengeId: string | null;
    /** What the challenge asks for: a grownup's approval, or the player's own age check. Null until known. */
    challengeKind: ChallengeKind | null;
    /** While pending, what a grownup with the player needs to approve on their own phone; null when there is none. */
    parentCode: ParentCode | null;
};
export type SettingsState = {
    session: Session | null;
    isLoaded: boolean;
    /** Why the session failed to load: a k-ID API error as is, and any other failure as `unavailable`. A UI shows an
     * error and offers `refresh()` to retry. */
    error: KidError | null;
    challenge: SettingsChallengeState;
    /** Whether the pending ask has been emailed, so a view stops offering to email it. */
    askEmailed: boolean;
    /** Why the ask on screen failed to send, while it is still on screen; a view shows it instead of keeping its own
     * copy of a call's result. Null once a newer ask starts, the email goes or the ask ends. */
    askError: KidError | null;
};
export type SettingsInputs = {
    sessionId: string;
    /** Resume an in-flight settings challenge; persist it from `onChallenge` and pass it back. */
    challengeId?: string;
};
export type SettingsOptions = {
    client: Client;
    initial: SettingsInputs;
    onChallenge?: (challengeId: string) => void;
    sessions?: SessionStore;
    /** The app-wide watcher that keeps polling an ask after this controller is destroyed; without one, the
     * controller polls its own asks only while started. */
    asks?: AskWatcher;
    pollIntervalMs?: number;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (handle: unknown) => void;
};
export interface SettingsController {
    getState(): SettingsState;
    subscribe(listener: () => void): () => void;
    /** Load the session (and resume a pending settings-challenge poll). Idempotent; call once after mount. */
    start(): void;
    /** Enable or disable a player-managed permission (opt-in / opt-out). */
    change(name: PermissionName, enabled: boolean): Promise<{
        ok: boolean;
        error?: KidError;
    }>;
    /** Request grownup approval for one or more guardian-managed permissions in a single request: mint one
     * settings challenge, email the grownup, then poll to completion. Omit `approverEmail` to email the linked one.
     * When the session has none (`session.hasApproverEmail === false`), omitting it shows a code a grownup with the
     * player can use instead; call it again with `approverEmail` to email the request too.
     *
     * A permission with a `verifiedAgeThreshold` needs the player's own age check instead. Without an email this
     * returns `invalid_request` when that check is needed; call it again with the player's own email. */
    upgrade(names: PermissionName[], approverEmail?: string): Promise<{
        ok: boolean;
        error?: KidError;
    }>;
    /** Replace the pending ask's expired parent code with a new one for the same request. */
    refreshParentCode(): Promise<{
        ok: boolean;
        error?: KidError;
    }>;
    /** Re-read the session (permissions change out of band). */
    refresh(): Promise<void>;
    destroy(): void;
}
export declare function createSettingsController(options: SettingsOptions): SettingsController;
export type { Permission };
//# sourceMappingURL=settings.d.ts.map