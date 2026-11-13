import type { PlatformAgeSignal } from './core/index';
/** Apple's Declared Age Range on iOS 26 and later, and Google Play Age Signals on Android, as the iOS and Android SDKs
 * ask for them; none on the web, so the gate asks the age as usual. A decline, or a failure, also falls back to the
 * age. */
export declare function platformAgeSignal(): ((ageGates: number[]) => Promise<PlatformAgeSignal | null>) | undefined;
