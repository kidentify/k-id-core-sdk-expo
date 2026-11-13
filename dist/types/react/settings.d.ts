/** Tier 2: the composable permission list. Player-managed permissions get an on/off control; guardian-managed
 * are staged with a tap and asked for in one request; prohibited are hidden. Place it inside <KidSettingsProvider>. */
export declare function KidPermissionSettings(): import("react/jsx-runtime").JSX.Element | null;
/** Tier 1: the prebuilt settings block. A titled surface wrapping <KidPermissionSettings>. */
export declare function KidSettings(): import("react/jsx-runtime").JSX.Element;
