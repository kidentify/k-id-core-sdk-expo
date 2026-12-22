import type { KidErrorCode, Permission, PermissionName, SettingsChallengeState } from '../core/index';
type SettingsStrings = {
    error: string;
    ageCheckFailed: string;
    grownupDeclined: string;
};
type VerifyAgeStrings = {
    error: string;
    invalidEmail: string;
};
type AskAnAdultStrings = {
    error: string;
    invalidEmail: string;
};
export type VerifyAgeStep = 'verify' | 'email' | 'sending';
export declare function verifyAgeStep(res: {
    ok: boolean;
    error?: {
        code: KidErrorCode;
    };
}, sentEmail: boolean): {
    step: VerifyAgeStep;
    failed?: KidErrorCode;
};
export declare function permissionRow(permission: Permission): 'guardian' | 'verifyAge' | 'player';
export declare function ageCheckFailed(challenge: SettingsChallengeState, name: PermissionName, failedCode: KidErrorCode | undefined): boolean;
export declare function verifyAgeAlert(challenge: SettingsChallengeState, name: PermissionName, failedCode: KidErrorCode | undefined, verifyAge: VerifyAgeStrings, settings: SettingsStrings): string | null;
export declare function unstage(staged: PermissionName[], permissions: Permission[]): PermissionName[];
export declare function settled(status: SettingsChallengeState['status']): boolean;
/** A failed ask's permissions, staged again so a retry sends the same list: a grownup ask whose own request failed,
 * or one the challenge settled as fail. A resumed ask that failed before its kind was known is not staged. */
export declare function restage(challenge: SettingsChallengeState, grownupAsk: boolean, staged: PermissionName[]): PermissionName[];
export declare function inFlight(challenge: SettingsChallengeState): boolean;
export declare function isAdded(challenge: SettingsChallengeState, staged: PermissionName[], name: PermissionName): boolean;
export declare function waiting(challenge: SettingsChallengeState): boolean;
/** The ask button takes no press while an ask is in flight, unless it retries a failed email, or while it is sending. */
export declare function askDisabled(challenge: SettingsChallengeState, retryEmail: boolean, asking: boolean): boolean;
/** The grownup form's failure while any permission it asked for is still off: a settled ask, or the controller's
 * `askError` for a send that failed. A failed ask whose kind is still unknown is shown as the grownup's. */
export declare function grownupFailure(challenge: SettingsChallengeState, grownupAsk: boolean, askError: boolean, permissions: Permission[]): 'declined' | 'failed' | null;
export declare function grownupMessage(failure: 'declined' | 'failed' | null, hasApproverEmail: boolean, failedCode: KidErrorCode | undefined, settings: SettingsStrings, askAnAdult: AskAnAdultStrings): string | null;
/** An alert is read out once per message it shows, so a re-render or StrictMode's repeated effect never repeats it. */
export declare function announces(announced: string | null, message: string): boolean;
export {};
