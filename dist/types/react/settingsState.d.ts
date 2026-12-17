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
export declare function restage(failed: boolean, challengeKind: SettingsChallengeState['challengeKind'], asked: PermissionName[], staged: PermissionName[]): PermissionName[];
export declare function afterAsk(res: {
    ok: boolean;
    error?: {
        code: KidErrorCode;
    };
}, asked: PermissionName[]): {
    staged: PermissionName[];
    askFailed: boolean;
    failedCode?: KidErrorCode;
};
export declare function keepsAskFailed(status: SettingsChallengeState['status']): boolean;
export declare function inFlight(challenge: SettingsChallengeState): boolean;
export declare function isAdded(challenge: SettingsChallengeState, staged: PermissionName[], name: PermissionName): boolean;
export declare function waiting(challenge: SettingsChallengeState): boolean;
export declare function askDisabled(challenge: SettingsChallengeState, needsEmail: boolean, approverEmail: string): boolean;
export declare function grownupFailure(challenge: SettingsChallengeState, askFailed: boolean, permissions: Permission[]): 'declined' | 'failed' | null;
export declare function grownupMessage(failure: 'declined' | 'failed' | null, hasApproverEmail: boolean, failedCode: KidErrorCode | undefined, settings: SettingsStrings, askAnAdult: AskAnAdultStrings): string | null;
/** An alert is read out once per message it shows, so a re-render or StrictMode's repeated effect never repeats it. */
export declare function announces(announced: string | null, message: string): boolean;
export {};
