import type { ClientAttestation } from './core/index';
type NativeAttestation = {
    isAppAttestSupported(): boolean;
    loadAppAttestKeyId(): string | null;
    saveAppAttestKeyId(keyId: string | null): void;
    generateAppAttestKey(): Promise<string>;
    attestAppAttestKey(keyId: string, clientDataHash: string): Promise<string>;
    generateAppAttestAssertion(keyId: string, clientDataHash: string): Promise<string>;
    keyAttestationChain(challenge: string): Promise<string[] | null>;
};
export declare function appAttest(native: NativeAttestation): ClientAttestation;
export declare function keyAttestation(native: NativeAttestation): ClientAttestation;
/** The mint's platform, with the device's evidence on a live key; a test key mints basic trust whatever it sends. */
export declare function deviceAttestation(platform: 'ios' | 'android', liveKey: boolean): ClientAttestation;
export {};
