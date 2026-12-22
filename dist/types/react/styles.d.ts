import { type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import type { ElementName } from '../core/index';
export type { ElementName };
export type AppearanceVariables = {
    colorPrimary: string;
    colorOnPrimary: string;
    colorText: string;
    colorTextMuted: string;
    colorSurface: string;
    colorSurfaceMuted: string;
    colorBorder: string;
    colorDanger: string;
    /** Default: the platform's system font. */
    fontFamily?: string;
    radius: number;
};
export type Appearance = {
    variables?: Partial<AppearanceVariables>;
    /** Per-element style overrides keyed by element name (`card`, `title`, `label`, `input`, `button`, `muted`,
     * `danger`, `verifyAge`, ...), applied over the defaults. */
    elements?: Partial<Record<ElementName, StyleProp<ViewStyle & TextStyle>>>;
};
declare function baseStyles(v: AppearanceVariables): Readonly<{
    card: {
        gap: number;
        width: string;
        padding: number;
        backgroundColor: string;
        borderWidth: number;
        borderColor: string;
        borderRadius: number;
    };
    title: {
        fontFamily: string;
        fontSize: number;
        fontWeight: "600";
        color: string;
    } | {
        fontFamily?: undefined;
        fontSize: number;
        fontWeight: "600";
        color: string;
    };
    label: {
        fontFamily: string;
        fontSize: number;
        fontWeight: "600";
        color: string;
    } | {
        fontFamily?: undefined;
        fontSize: number;
        fontWeight: "600";
        color: string;
    };
    input: {
        fontFamily: string;
        paddingVertical: number;
        paddingHorizontal: number;
        borderWidth: number;
        borderColor: string;
        borderRadius: number;
        color: string;
        fontSize: number;
    } | {
        fontFamily?: undefined;
        paddingVertical: number;
        paddingHorizontal: number;
        borderWidth: number;
        borderColor: string;
        borderRadius: number;
        color: string;
        fontSize: number;
    };
    button: {
        fontFamily: string;
        paddingVertical: number;
        paddingHorizontal: number;
        borderRadius: number;
        backgroundColor: string;
        color: string;
        fontSize: number;
        fontWeight: "600";
        alignItems: "center";
    } | {
        fontFamily?: undefined;
        paddingVertical: number;
        paddingHorizontal: number;
        borderRadius: number;
        backgroundColor: string;
        color: string;
        fontSize: number;
        fontWeight: "600";
        alignItems: "center";
    };
    muted: {
        fontFamily: string;
        color: string;
        fontSize: number;
    } | {
        fontFamily?: undefined;
        color: string;
        fontSize: number;
    };
    danger: {
        fontFamily: string;
        color: string;
        fontSize: number;
    } | {
        fontFamily?: undefined;
        color: string;
        fontSize: number;
    };
    row: {
        flexDirection: "row";
        alignItems: "center";
        justifyContent: "space-between";
        gap: number;
    };
    askForm: {
        gap: number;
    };
    controlColumn: {
        alignItems: "flex-end";
        gap: number;
    };
    parentCode: {
        fontFamily: string;
        color: string;
        fontSize: number;
        fontWeight: "500";
        letterSpacing: number;
        textAlign: "center";
    } | {
        fontFamily?: undefined;
        color: string;
        fontSize: number;
        fontWeight: "500";
        letterSpacing: number;
        textAlign: "center";
    };
    pill: {
        fontFamily: string;
        paddingVertical: number;
        paddingHorizontal: number;
        borderRadius: number;
        fontSize: number;
        fontWeight: "600";
    } | {
        fontFamily?: undefined;
        paddingVertical: number;
        paddingHorizontal: number;
        borderRadius: number;
        fontSize: number;
        fontWeight: "600";
    };
    pillAsk: {
        borderWidth: number;
        borderColor: string;
        backgroundColor: string;
        color: string;
    };
    pillAdded: {
        borderWidth: number;
        borderColor: string;
        backgroundColor: string;
        color: string;
    };
    verifyAge: {};
    selectJurisdiction: {};
    collectAge: {};
    askAnAdult: {};
    settings: {};
}>;
export type ResolvedStyles = {
    variables: AppearanceVariables;
    base: ReturnType<typeof baseStyles>;
    elements: Appearance['elements'];
};
export declare function resolveStyles(appearance: Appearance | undefined): ResolvedStyles;
export declare const KidStyleContext: import("react").Context<ResolvedStyles>;
type ElementStyle = StyleProp<ViewStyle & TextStyle>;
export declare function splitTextStyle(style: ElementStyle): {
    view: ViewStyle;
    text: TextStyle;
};
export declare function useEl(): (...keys: ElementName[]) => ElementStyle;
export declare function useKidVariables(): AppearanceVariables;
