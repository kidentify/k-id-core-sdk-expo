import { type ReactNode } from 'react';
import { type DeclareInput, type KidLocalization } from '../core/index';
import { type Appearance } from './styles';
/** The integration config, read once at mount; later prop changes are ignored. Applied only while you use a test key. */
export type KidDeclare = DeclareInput;
export type KidCoreProviderProps = {
    publishableKey: string;
    /** The k-ID API URL Kai shows for your key. */
    baseUrl: string;
    /** Sent as `Kid-App-Id`. Default: the bundle id on iOS, the package name on Android (in Expo Go, Expo Go's). */
    appId?: string;
    appearance?: Appearance;
    /** Partial widget-copy overrides (wording or a locale's strings), merged over the English defaults. */
    localization?: KidLocalization;
    declare?: KidDeclare;
    children: ReactNode;
};
export declare function KidCoreProvider({ publishableKey, baseUrl, appId, appearance, localization, declare, children, }: KidCoreProviderProps): import("react/jsx-runtime").JSX.Element;
