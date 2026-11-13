import { type Client, type DeviceKeyProvider } from './core/index';
export interface ClientOptions {
    /** Sent as `Authorization: Bearer`. */
    publishableKey?: string;
    /** The absolute `/fapi` endpoint. */
    baseUrl: string;
    /** Sent as `Kid-App-Id` in place of the `Origin` a native request lacks. Default: the bundle id on iOS, the package
     * name on Android. */
    appId?: string | null;
    fetchImpl?: typeof fetch;
    deviceKeys?: DeviceKeyProvider;
    /** The locale of the localization the player sees, which their emails and the pages they open follow. */
    locale?: () => string | undefined;
}
export declare function createClient({ publishableKey, baseUrl, appId, fetchImpl, deviceKeys, locale }: ClientOptions): Client;
