import {
  DEFAULT_STRINGS,
  JURISDICTIONS,
  KidError,
  MAX_DECLARE_ATTEMPTS,
  announces,
  askDisabled,
  createAgeGateController,
  createAskWatcher,
  createClient,
  createSessionStore,
  createSettingsController,
  declareRetryDelayMs,
  format,
  grownupFailure,
  grownupMessage,
  inFlight,
  isAdded,
  isLiveKey,
  isRetryableDeclareError,
  localKidError,
  localizeJurisdictions,
  mergeStrings,
  permissionRow,
  qrRuns,
  refreshedCodeFocus,
  restage,
  resumableChallengeId,
  textDirection,
  unstage,
  verifyAgeAlert,
  verifyAgeStep,
  waiting
} from "./chunk-ERZKQ3UY.js";
import "./chunk-NNV7JEVJ.js";

// src/react/provider.tsx
import { useEffect as useEffect4, useMemo as useMemo5, useRef as useRef3, useState as useState2 } from "react";

// ../core-sdk-js/src/react/context.ts
import { createContext, useContext, useMemo, useSyncExternalStore } from "react";
var KidCoreContext = createContext(null);
function useKidCoreContext() {
  const ctx = useContext(KidCoreContext);
  if (!ctx) throw new Error("Wrap your app in <KidCoreProvider> before using k-ID hooks or components.");
  return ctx;
}
function useKidStrings() {
  return useKidCoreContext().strings;
}
function useKidJurisdictions() {
  const { strings, locale } = useKidCoreContext();
  return useMemo(() => localizeJurisdictions(strings, locale), [strings, locale]);
}
var KidSessionContext = createContext(null);
function useAgeGateController() {
  const ctx = useContext(KidSessionContext);
  if (!ctx) throw new Error("Wrap the flow in <KidSessionProvider> before using k-ID hooks or components.");
  return ctx.controller;
}
function useAgeGateState() {
  const controller = useAgeGateController();
  return useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
}
var KidSettingsContext = createContext(null);
function useSettingsController() {
  const ctx = useContext(KidSettingsContext);
  if (!ctx) throw new Error("Wrap the settings surface in <KidSettingsProvider> before using its hooks or components.");
  return ctx.controller;
}
function useSettingsState() {
  const controller = useSettingsController();
  return useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
}

// ../core-sdk-js/src/react/hooks.ts
import { useSyncExternalStore as useSyncExternalStore2 } from "react";
function useKidAgeGate() {
  const controller = useAgeGateController();
  const state = useAgeGateState();
  return {
    status: state.status,
    challengeId: state.challengeId,
    challengeKind: state.challengeKind,
    sessionId: state.sessionId,
    error: state.error,
    requirements: state.requirements,
    submit: controller.submit,
    parentCode: state.parentCode,
    refreshParentCode: controller.refreshParentCode
  };
}
var BEFORE_SESSION = {
  status: "running",
  step: null,
  challengeId: null,
  rawChallengeStatus: null,
  expiresAt: null,
  error: null
};
var noSubscription = () => () => {
};
function useSessionVerifyAgeController() {
  useAgeGateState();
  return useAgeGateController().sessionVerifyAge();
}
function useSessionVerifyAge() {
  const controller = useSessionVerifyAgeController();
  const getState = () => controller?.getState() ?? BEFORE_SESSION;
  const state = useSyncExternalStore2(controller?.subscribe ?? noSubscription, getState, getState);
  return {
    ...state,
    start: () => controller?.start(),
    submit: (email) => {
      if (!controller) return Promise.resolve({ ok: false, error: localKidError("invalid_request") });
      controller.setEmail(email);
      return controller.submit();
    }
  };
}
function useKidSession() {
  const controller = useAgeGateController();
  const state = useAgeGateState();
  const verifyAge = useSessionVerifyAge();
  const permissions = {};
  for (const p of state.session?.permissions ?? []) permissions[p.name] = p.enabled;
  return {
    session: state.session,
    permissions,
    sessionId: state.sessionId,
    isLoaded: state.session !== null,
    ageVerification: state.session?.ageVerification ?? null,
    verifyAge,
    refresh: controller.refreshSession
  };
}
function useKidPermission() {
  const state = useAgeGateState();
  const byName = new Map((state.session?.permissions ?? []).map((p) => [p.name, p]));
  return {
    can: (name) => byName.get(name)?.enabled ?? false,
    get: (name) => byName.get(name) ?? null
  };
}
function useKidPermissionSettings() {
  const controller = useSettingsController();
  const state = useSettingsState();
  return {
    permissions: state.session?.permissions ?? [],
    isLoaded: state.isLoaded,
    error: state.error,
    change: controller.change,
    hasApproverEmail: state.session?.hasApproverEmail !== false,
    upgrade: controller.upgrade,
    challenge: state.challenge,
    refreshParentCode: controller.refreshParentCode,
    refresh: controller.refresh
  };
}
function useKidChallenge() {
  const state = useAgeGateState();
  return {
    challengeId: state.challengeId,
    status: state.rawChallengeStatus,
    expiresAt: state.expiresAt
  };
}

// ../core-sdk-js/src/react/parentCode.ts
import { useEffect, useState } from "react";
var MAX_TIMEOUT_MS = 2 ** 31 - 1;
function useParentCodeExpired(parentCode) {
  const expiresAt = parentCode?.expiresAt ? Date.parse(parentCode.expiresAt) : Number.NaN;
  const [expired, setExpired] = useState(() => Date.now() >= expiresAt);
  useEffect(() => {
    const remaining = expiresAt - Date.now();
    setExpired(remaining <= 0);
    if (!(remaining > 0)) return;
    const timer = setTimeout(() => setExpired(true), Math.min(remaining, MAX_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  return expired;
}

// ../core-sdk-js/src/react/slots.ts
import { Children, isValidElement } from "react";
function collectSlots(children, types) {
  const slots = {};
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    for (const [status, type] of Object.entries(types)) {
      if (child.type === type) slots[status] = child;
    }
  });
  return slots;
}

// ../core-sdk-js/src/react/sessionProvider.tsx
import { useEffect as useEffect2, useMemo as useMemo2, useRef, useSyncExternalStore as useSyncExternalStore3 } from "react";
import { jsx } from "react/jsx-runtime";
function KidSessionProvider({
  jurisdiction,
  age,
  email,
  challengeId,
  sessionId,
  onChallenge,
  onSession,
  onClaim,
  children
}) {
  const { client, sessions, declarationStatus, declarationError } = useKidCoreContext();
  const controllerRef = useRef(null);
  if (!controllerRef.current) {
    controllerRef.current = createAgeGateController({
      client,
      sessions,
      initial: { jurisdiction, age, email, challengeId, sessionId }
    });
  }
  const controller = controllerRef.current;
  useEffect2(() => {
    if (declarationStatus === "error") {
      controller.declarationFailed(declarationError);
      return;
    }
    if (declarationStatus !== "ready") return;
    controller.start();
    return () => controller.destroy();
  }, [controller, declarationStatus, declarationError]);
  const ageKey = JSON.stringify(age ?? null);
  useEffect2(() => {
    controller.configure({ jurisdiction, age, email });
  }, [controller, jurisdiction, ageKey, email]);
  const outChallengeId = useSyncExternalStore3(
    controller.subscribe,
    () => resumableChallengeId(controller.getState()),
    () => resumableChallengeId(controller.getState())
  );
  const outSessionId = useSyncExternalStore3(
    controller.subscribe,
    () => controller.getState().sessionId,
    () => controller.getState().sessionId
  );
  const firedChallenge = useRef(null);
  useEffect2(() => {
    if (outChallengeId && outChallengeId !== firedChallenge.current) {
      firedChallenge.current = outChallengeId;
      onChallenge?.(outChallengeId);
    }
  }, [outChallengeId, onChallenge]);
  const firedSession = useRef(null);
  useEffect2(() => {
    if (outSessionId && outSessionId !== firedSession.current) {
      firedSession.current = outSessionId;
      onSession?.(outSessionId);
    }
  }, [outSessionId, onSession]);
  const outClaimToken = useSyncExternalStore3(
    controller.subscribe,
    () => controller.getState().claimToken,
    () => controller.getState().claimToken
  );
  const firedClaim = useRef(null);
  useEffect2(() => {
    if (outClaimToken && outClaimToken !== firedClaim.current) {
      firedClaim.current = outClaimToken;
      onClaim?.(outClaimToken);
    }
  }, [outClaimToken, onClaim]);
  const value = useMemo2(() => ({ controller }), [controller]);
  return /* @__PURE__ */ jsx(KidSessionContext.Provider, { value, children });
}

// ../core-sdk-js/src/react/settingsProvider.tsx
import { useEffect as useEffect3, useMemo as useMemo3, useRef as useRef2 } from "react";
import { jsx as jsx2 } from "react/jsx-runtime";
function KidSettingsProvider({ sessionId, challengeId, onChallenge, children }) {
  const { client, sessions, asks } = useKidCoreContext();
  const onChallengeRef = useRef2(onChallenge);
  onChallengeRef.current = onChallenge;
  const controllerRef = useRef2(null);
  if (!controllerRef.current) {
    controllerRef.current = createSettingsController({
      client,
      sessions,
      asks,
      initial: { sessionId, challengeId },
      onChallenge: (id) => onChallengeRef.current?.(id)
    });
  }
  const controller = controllerRef.current;
  useEffect3(() => {
    controller.start();
    return () => controller.destroy();
  }, [controller]);
  const value = useMemo3(() => ({ controller }), [controller]);
  return /* @__PURE__ */ jsx2(KidSettingsContext.Provider, { value, children });
}

// src/react/styles.ts
import { createContext as createContext2, useContext as useContext2, useMemo as useMemo4 } from "react";
import { StyleSheet } from "react-native";
var DEFAULT_VARIABLES = {
  colorPrimary: "#4f46e5",
  colorOnPrimary: "#ffffff",
  colorText: "#111827",
  colorTextMuted: "#6b7280",
  colorSurface: "#ffffff",
  colorSurfaceMuted: "#f3f4f6",
  colorBorder: "#e5e7eb",
  colorDanger: "#dc2626",
  radius: 12
};
function baseStyles(v) {
  const font = v.fontFamily ? { fontFamily: v.fontFamily } : {};
  return StyleSheet.create({
    card: {
      gap: 12,
      width: "100%",
      padding: 20,
      backgroundColor: v.colorSurface,
      borderWidth: 1,
      borderColor: v.colorBorder,
      borderRadius: v.radius
    },
    title: { ...font, fontSize: 16, fontWeight: "600", color: v.colorText },
    label: { ...font, fontSize: 14, fontWeight: "600", color: v.colorText },
    input: {
      ...font,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderWidth: 1,
      borderColor: v.colorBorder,
      borderRadius: v.radius / 2,
      color: v.colorText,
      fontSize: 16
    },
    button: {
      ...font,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: v.radius / 2,
      backgroundColor: v.colorPrimary,
      color: v.colorOnPrimary,
      fontSize: 16,
      fontWeight: "600",
      alignItems: "center"
    },
    muted: { ...font, color: v.colorTextMuted, fontSize: 14 },
    danger: { ...font, color: v.colorDanger, fontSize: 14 },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
    askForm: { gap: 12 },
    controlColumn: { alignItems: "flex-end", gap: 4 },
    parentCode: {
      ...font,
      color: v.colorPrimary,
      fontSize: 32,
      fontWeight: "500",
      letterSpacing: 32 * 0.2,
      textAlign: "center"
    },
    pill: {
      ...font,
      paddingVertical: 4,
      paddingHorizontal: 12,
      borderRadius: 999,
      fontSize: 13,
      fontWeight: "600"
    },
    pillAsk: { borderWidth: 1, borderColor: v.colorBorder, backgroundColor: "transparent", color: v.colorText },
    pillAdded: {
      borderWidth: 1,
      borderColor: v.colorPrimary,
      backgroundColor: v.colorPrimary,
      color: v.colorOnPrimary
    },
    verifyAge: {},
    selectJurisdiction: {},
    collectAge: {},
    askAnAdult: {},
    settings: {}
  });
}
function resolveStyles(appearance) {
  const variables = { ...DEFAULT_VARIABLES, ...appearance?.variables };
  return { variables, base: baseStyles(variables), elements: appearance?.elements };
}
var KidStyleContext = createContext2(resolveStyles(void 0));
var TEXT_KEYS = /* @__PURE__ */ new Set([
  "color",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "textAlign",
  "textDecorationLine",
  "textTransform"
]);
function splitTextStyle(style) {
  const flat = StyleSheet.flatten(style) ?? {};
  const view = {};
  const text = {};
  for (const [key, value] of Object.entries(flat)) (TEXT_KEYS.has(key) ? text : view)[key] = value;
  return { view, text };
}
function useEl() {
  const { base, elements } = useContext2(KidStyleContext);
  return useMemo4(
    () => (...keys) => keys.flatMap((key) => [base[key], elements?.[key]]),
    [base, elements]
  );
}
function useKidVariables() {
  return useContext2(KidStyleContext).variables;
}

// src/react/provider.tsx
import { jsx as jsx3 } from "react/jsx-runtime";
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function KidCoreProvider({
  publishableKey,
  baseUrl,
  appId,
  appearance,
  localization,
  declare,
  children
}) {
  const strings = useMemo5(() => mergeStrings(localization), [localization]);
  const locale = localization?.locale;
  const dir = textDirection(locale);
  const styles = useMemo5(() => resolveStyles(appearance), [appearance]);
  const localeRef = useRef3(locale);
  localeRef.current = locale;
  const clientRef = useRef3(null);
  if (!clientRef.current)
    clientRef.current = createClient({ publishableKey, baseUrl, appId, locale: () => localeRef.current });
  const client = clientRef.current;
  const sessionsRef = useRef3(null);
  if (!sessionsRef.current) sessionsRef.current = createSessionStore();
  const sessions = sessionsRef.current;
  const asksRef = useRef3(null);
  if (!asksRef.current) asksRef.current = createAskWatcher({ client, sessions });
  const asks = asksRef.current;
  useEffect4(() => {
    asks.start();
    return () => asks.stop();
  }, [asks]);
  const declared = isLiveKey(publishableKey) ? void 0 : declare;
  const [declarationStatus, setDeclarationStatus] = useState2(declared ? "pending" : "ready");
  const [declarationError, setDeclarationError] = useState2();
  const started = useRef3(false);
  useEffect4(() => {
    if (!declared || started.current) return;
    started.current = true;
    void (async () => {
      for (let attempt = 1; ; attempt++) {
        try {
          await client.declare(declared);
          setDeclarationStatus("ready");
          return;
        } catch (e) {
          if (attempt >= MAX_DECLARE_ATTEMPTS || !isRetryableDeclareError(e)) {
            console.error("[k-ID] declare failed", e);
            setDeclarationError(e);
            setDeclarationStatus("error");
            return;
          }
          await sleep(declareRetryDelayMs(attempt));
        }
      }
    })();
  }, [client, declared]);
  const value = useMemo5(
    () => ({ client, sessions, asks, strings, locale, dir, declarationStatus, declarationError }),
    [client, sessions, asks, strings, locale, dir, declarationStatus, declarationError]
  );
  return /* @__PURE__ */ jsx3(KidCoreContext.Provider, { value, children: /* @__PURE__ */ jsx3(KidStyleContext.Provider, { value: styles, children }) });
}

// src/react/components.tsx
import { useEffect as useEffect5, useMemo as useMemo6, useRef as useRef4, useState as useState3, useSyncExternalStore as useSyncExternalStore4 } from "react";
import {
  AccessibilityInfo,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View
} from "react-native";
import { Fragment, jsx as jsx4, jsxs } from "react/jsx-runtime";
var DEFAULT_AGE_METHOD_PREFERENCE = ["age-slider", "date-of-birth"];
function isAgeMethod(method) {
  return method === "date-of-birth" || method === "age-slider";
}
function KidButton({
  label,
  disabled,
  onPress,
  elements = ["button"],
  accessibilityLabel
}) {
  const el = useEl();
  const { view, text } = splitTextStyle(el(...elements));
  return /* @__PURE__ */ jsx4(
    Pressable,
    {
      accessibilityRole: "button",
      accessibilityLabel: accessibilityLabel ?? label,
      accessibilityState: { disabled: !!disabled },
      disabled,
      onPress,
      style: ({ pressed }) => [view, { opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }],
      children: /* @__PURE__ */ jsx4(Text, { style: text, children: label })
    }
  );
}
function useInputColors() {
  const v = useKidVariables();
  return { placeholderTextColor: v.colorTextMuted, selectionColor: v.colorPrimary };
}
function KidSelectJurisdiction({ onSelect } = {}) {
  const controller = useAgeGateController();
  const state = useAgeGateState();
  const t = useKidStrings().jurisdiction;
  const jurisdictions = useKidJurisdictions();
  const el = useEl();
  const v = useKidVariables();
  const inputColors = useInputColors();
  const [query, setQuery] = useState3("");
  const [code, setCode] = useState3("");
  const matches = useMemo6(() => {
    const q = query.trim().toLowerCase();
    if (!q) return jurisdictions;
    return jurisdictions.filter((j) => j.name.toLowerCase().includes(q) || j.code.toLowerCase() === q);
  }, [jurisdictions, query]);
  if (state.step !== "jurisdiction") return null;
  function submit() {
    if (!code) return;
    controller.setJurisdiction(code);
    onSelect?.(code);
  }
  return /* @__PURE__ */ jsxs(View, { style: el("card", "selectJurisdiction"), children: [
    /* @__PURE__ */ jsx4(Text, { style: el("label"), children: t.label }),
    /* @__PURE__ */ jsx4(
      TextInput,
      {
        style: el("input"),
        ...inputColors,
        accessibilityLabel: t.label,
        placeholder: t.placeholder,
        value: query,
        onChangeText: setQuery,
        autoCorrect: false
      }
    ),
    /* @__PURE__ */ jsx4(ScrollView, { style: { maxHeight: 240 }, nestedScrollEnabled: true, keyboardShouldPersistTaps: "handled", children: matches.map((j) => {
      const selected = j.code === code;
      return /* @__PURE__ */ jsx4(
        Pressable,
        {
          accessibilityRole: "radio",
          accessibilityState: { selected },
          onPress: () => setCode(j.code),
          style: {
            paddingVertical: 8,
            paddingHorizontal: 8,
            borderRadius: v.radius / 2,
            backgroundColor: selected ? v.colorSurfaceMuted : "transparent"
          },
          children: /* @__PURE__ */ jsx4(Text, { style: [el("muted"), selected ? { color: v.colorText, fontWeight: "600" } : null], children: j.name })
        },
        j.code
      );
    }) }),
    /* @__PURE__ */ jsx4(KidButton, { label: t.submit, disabled: !code, onPress: submit })
  ] });
}
var MAX_SLIDER_AGE = 35;
var THUMB_SIZE = 24;
function sliderAgeLabel(age) {
  if (age === void 0) return "-";
  return age === MAX_SLIDER_AGE ? `${age}+` : age;
}
function AgeSlider({
  age,
  onChange,
  accessibilityLabel
}) {
  const v = useKidVariables();
  const el = useEl();
  const width = useRef4(0);
  const startX = useRef4(0);
  const onChangeRef = useRef4(onChange);
  onChangeRef.current = onChange;
  const responder = useMemo6(() => {
    const pick = (x) => {
      const track = width.current - THUMB_SIZE;
      if (track <= 0) return;
      const ratio = Math.min(1, Math.max(0, (x - THUMB_SIZE / 2) / track));
      onChangeRef.current(Math.round(1 + ratio * (MAX_SLIDER_AGE - 1)));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        startX.current = e.nativeEvent.locationX;
        pick(startX.current);
      },
      onPanResponderMove: (_, gesture) => pick(startX.current + gesture.dx)
    });
  }, []);
  const [focused, setFocused] = useState3(false);
  const shown = age ?? 1;
  const offset = `${(shown - 1) / (MAX_SLIDER_AGE - 1) * 100}%`;
  const set = (next) => onChange(Math.min(MAX_SLIDER_AGE, Math.max(1, next)));
  const step = (delta) => set(shown + delta);
  const keyboard = {};
  if (Platform.OS === "web") {
    const keys = {
      ArrowRight: () => shown + 1,
      ArrowUp: () => shown + 1,
      ArrowLeft: () => shown - 1,
      ArrowDown: () => shown - 1,
      PageUp: () => shown + 5,
      PageDown: () => shown - 5,
      Home: () => 1,
      End: () => MAX_SLIDER_AGE
    };
    Object.assign(keyboard, {
      focusable: true,
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
      onKeyDown: (e) => {
        const next = keys[e.key];
        if (!next) return;
        e.preventDefault();
        set(next());
      },
      "aria-valuemin": 1,
      "aria-valuemax": MAX_SLIDER_AGE,
      "aria-valuenow": age,
      "aria-valuetext": String(sliderAgeLabel(age))
    });
  }
  return /* @__PURE__ */ jsx4(
    View,
    {
      ...responder.panHandlers,
      ...keyboard,
      style: [
        { height: 40, justifyContent: "center" },
        el("input"),
        { borderWidth: 0, paddingHorizontal: 0 },
        focused && { outlineStyle: "solid", outlineWidth: 2, outlineOffset: 2, outlineColor: v.colorPrimary }
      ],
      onLayout: (e) => {
        width.current = e.nativeEvent.layout.width;
      },
      accessible: true,
      accessibilityRole: "adjustable",
      accessibilityLabel,
      accessibilityValue: { min: 1, max: MAX_SLIDER_AGE, now: age, text: String(sliderAgeLabel(age)) },
      accessibilityActions: [{ name: "increment" }, { name: "decrement" }],
      onAccessibilityAction: (e) => step(e.nativeEvent.actionName === "increment" ? 1 : -1),
      children: /* @__PURE__ */ jsxs(View, { pointerEvents: "none", style: { marginHorizontal: THUMB_SIZE / 2 }, children: [
        /* @__PURE__ */ jsx4(View, { style: { height: 4, borderRadius: 2, backgroundColor: v.colorBorder } }),
        /* @__PURE__ */ jsx4(
          View,
          {
            style: { position: "absolute", height: 4, borderRadius: 2, width: offset, backgroundColor: v.colorPrimary }
          }
        ),
        /* @__PURE__ */ jsx4(
          View,
          {
            style: {
              position: "absolute",
              top: 2 - THUMB_SIZE / 2,
              left: offset,
              marginLeft: -THUMB_SIZE / 2,
              width: THUMB_SIZE,
              height: THUMB_SIZE,
              borderRadius: THUMB_SIZE / 2,
              backgroundColor: v.colorPrimary
            }
          }
        )
      ] })
    }
  );
}
var DATE_OF_BIRTH = /^\d{4}-\d{2}-\d{2}$/;
function KidCollectAge({
  methods,
  onSubmit
} = {}) {
  const controller = useAgeGateController();
  const state = useAgeGateState();
  const t = useKidStrings().age;
  const el = useEl();
  const inputColors = useInputColors();
  const [dob, setDob] = useState3("");
  const [age, setAge] = useState3();
  if (state.step !== "age") return null;
  const approved = state.requirements?.approvedAgeCollectionMethods?.filter(isAgeMethod);
  if (!approved) return null;
  const preferred = (methods ?? DEFAULT_AGE_METHOD_PREFERENCE).filter((m) => approved.includes(m));
  const method = preferred[0] ?? approved[0];
  if (!method) return null;
  function submit() {
    let signal;
    if (method === "date-of-birth") signal = { dateOfBirth: dob };
    else if (age !== void 0) signal = { age };
    else return;
    controller.setAge(signal);
    onSubmit?.(signal);
  }
  if (method === "date-of-birth") {
    return /* @__PURE__ */ jsxs(View, { style: el("card", "collectAge"), children: [
      /* @__PURE__ */ jsx4(Text, { style: el("label"), children: t.dateOfBirthLabel }),
      /* @__PURE__ */ jsx4(
        TextInput,
        {
          style: el("input"),
          ...inputColors,
          accessibilityLabel: t.dateOfBirthLabel,
          placeholder: "YYYY-MM-DD",
          value: dob,
          onChangeText: setDob,
          keyboardType: "numbers-and-punctuation",
          autoComplete: "birthdate-full",
          maxLength: 10
        }
      ),
      /* @__PURE__ */ jsx4(KidButton, { label: t.submit, disabled: !DATE_OF_BIRTH.test(dob), onPress: submit })
    ] });
  }
  return /* @__PURE__ */ jsxs(View, { style: el("card", "collectAge"), children: [
    /* @__PURE__ */ jsx4(Text, { style: el("label"), children: format(t.ageLabel, { age: sliderAgeLabel(age) }) }),
    /* @__PURE__ */ jsx4(AgeSlider, { age, onChange: setAge, accessibilityLabel: format(t.ageLabel, { age: sliderAgeLabel(age) }) }),
    /* @__PURE__ */ jsx4(KidButton, { label: t.submit, disabled: age === void 0, onPress: submit })
  ] });
}
function AnnouncedAlert({ message }) {
  const el = useEl();
  const announced = useRef4(null);
  useEffect5(() => {
    if (!announces(announced.current, message)) return;
    announced.current = message;
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
  return /* @__PURE__ */ jsx4(Text, { accessibilityRole: "alert", style: el("danger"), children: message });
}
function ChallengeEmailForm({
  strings: t,
  name,
  setEmail: commitEmail,
  submit: send,
  onSent
}) {
  const el = useEl();
  const inputColors = useInputColors();
  const [email, setEmail] = useState3("");
  const [busy, setBusy] = useState3(false);
  const [error, setError] = useState3(null);
  async function submit() {
    setBusy(true);
    setError(null);
    commitEmail(email);
    try {
      const res = await send();
      if (res.ok) onSent?.({ email });
      else setError(res.error?.code === "invalid_request" ? t.invalidEmail : t.error);
    } catch {
      setError(t.error);
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ jsxs(View, { style: el("card", name), children: [
    /* @__PURE__ */ jsx4(Text, { style: el("label"), children: t.title }),
    /* @__PURE__ */ jsx4(Text, { style: el("muted"), children: t.description }),
    /* @__PURE__ */ jsx4(
      TextInput,
      {
        style: el("input"),
        ...inputColors,
        accessibilityLabel: t.title,
        placeholder: t.emailPlaceholder,
        value: email,
        onChangeText: setEmail,
        keyboardType: "email-address",
        autoCapitalize: "none",
        autoCorrect: false,
        autoComplete: "email",
        textContentType: "emailAddress",
        onSubmitEditing: () => void (email && !busy && submit())
      }
    ),
    /* @__PURE__ */ jsx4(KidButton, { label: busy ? t.submitting : t.submit, disabled: busy || !email, onPress: () => void submit() }),
    error ? /* @__PURE__ */ jsx4(AnnouncedAlert, { message: error }) : null
  ] });
}
function GateEmailForm({
  step,
  strings,
  name,
  onSent
}) {
  const controller = useAgeGateController();
  const state = useAgeGateState();
  const parentCode = step === "parentalConsent" ? state.parentCode : null;
  const form = state.step === step && !state.emailProvided ? /* @__PURE__ */ jsx4(
    ChallengeEmailForm,
    {
      strings,
      name,
      setEmail: controller.setEmail,
      submit: controller.submit,
      onSent
    }
  ) : null;
  if (!parentCode) return form;
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx4(KidParentCode, { parentCode, refresh: controller.refreshParentCode }),
    form ? /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx4(OrDivider, {}),
      form
    ] }) : null
  ] });
}
var QR_QUIET_ZONE = 4;
var QR_SIZE = 192;
function QrCode({ url, label }) {
  const { cells: size, runs } = useMemo6(() => qrRuns(url), [url]);
  const cells = size + QR_QUIET_ZONE * 2;
  const unit = Math.floor(QR_SIZE / cells);
  return /* @__PURE__ */ jsx4(
    View,
    {
      accessible: true,
      accessibilityRole: "image",
      accessibilityLabel: label,
      testID: "kid-parent-qr",
      style: { width: unit * cells, height: unit * cells, backgroundColor: "#fff", alignSelf: "center" },
      children: runs.map(({ x, y, length }) => /* @__PURE__ */ jsx4(
        View,
        {
          style: {
            position: "absolute",
            left: (x + QR_QUIET_ZONE) * unit,
            top: (y + QR_QUIET_ZONE) * unit,
            width: length * unit,
            height: unit,
            backgroundColor: "#000"
          }
        },
        `${x}-${y}`
      ))
    }
  );
}
var keepUntranslated = Platform.OS === "web" ? (node) => node?.setAttribute("translate", "no") : void 0;
function OrDivider() {
  const t = useKidStrings().askAnAdult;
  const el = useEl();
  const v = useKidVariables();
  const line = { flex: 1, height: 1, backgroundColor: v.colorBorder };
  return /* @__PURE__ */ jsxs(View, { style: { flexDirection: "row", alignItems: "center", gap: 12 }, children: [
    /* @__PURE__ */ jsx4(View, { style: line }),
    /* @__PURE__ */ jsx4(Text, { style: el("muted"), children: t.or }),
    /* @__PURE__ */ jsx4(View, { style: line })
  ] });
}
function KidParentCode({ parentCode, refresh }) {
  const t = useKidStrings().askAnAdult;
  const el = useEl();
  const expired = useParentCodeExpired(parentCode);
  const [busy, setBusy] = useState3(false);
  const [failed, setFailed] = useState3(false);
  const [afterRefresh, setAfterRefresh] = useState3(null);
  const buttonRef = useRef4(null);
  const codeRef = useRef4(null);
  const showExpired = expired || busy;
  const codeText = `${t.codeLabel}: ${parentCode.code}`;
  useEffect5(() => {
    if (!afterRefresh || showExpired) return;
    setAfterRefresh(null);
    if (Platform.OS === "web") {
      if (afterRefresh === "focus") codeRef.current?.focus();
      return;
    }
    AccessibilityInfo.announceForAccessibility(codeText);
  }, [afterRefresh, showExpired, codeText]);
  async function getNewCode() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const res = await refresh().catch(() => ({ ok: false }));
    if (res.ok) {
      setAfterRefresh(
        refreshedCodeFocus(
          Platform.OS === "web" ? {
            web: true,
            focusOnButton: !!buttonRef.current?.contains(document.activeElement)
          } : { web: false }
        )
      );
    }
    setFailed(!res.ok);
    setBusy(false);
  }
  return /* @__PURE__ */ jsxs(View, { style: el("card", "askAnAdult"), children: [
    /* @__PURE__ */ jsx4(Text, { style: el("title"), children: t.codeTitle }),
    showExpired ? /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx4(Text, { style: el("muted"), children: t.codeExpiredDescription }),
      /* @__PURE__ */ jsx4(View, { ref: buttonRef, children: /* @__PURE__ */ jsx4(KidButton, { label: busy ? t.refreshingCode : t.refreshCode, onPress: () => void getNewCode() }) }),
      failed ? /* @__PURE__ */ jsx4(AnnouncedAlert, { message: t.refreshCodeError }) : null
    ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
      /* @__PURE__ */ jsx4(Text, { style: el("muted"), children: t.codeDescription }),
      /* @__PURE__ */ jsx4(QrCode, { url: parentCode.url, label: t.qrCodeScreenReaderLabel }),
      /* @__PURE__ */ jsx4(Text, { style: el("muted"), children: format(t.codeWebsite, { website: parentCode.website }) })
    ] }),
    /* @__PURE__ */ jsx4(View, { accessibilityLiveRegion: "polite", "aria-live": "polite", children: showExpired ? null : (
      // Read out as "Code: K7M4XP"; only the code shows.
      /* @__PURE__ */ jsx4(View, { ref: codeRef, accessible: true, accessibilityLabel: codeText, tabIndex: -1, testID: "kid-parent-code", children: /* @__PURE__ */ jsx4(Text, { ref: keepUntranslated, style: el("parentCode"), children: parentCode.code }) })
    ) })
  ] });
}
function KidAskAnAdult({ onSent } = {}) {
  const t = useKidStrings().askAnAdult;
  return /* @__PURE__ */ jsx4(GateEmailForm, { step: "parentalConsent", strings: t, name: "askAnAdult", onSent });
}
function KidVerifyAge({ onSent } = {}) {
  const t = useKidStrings().verifyAge;
  return /* @__PURE__ */ jsx4(GateEmailForm, { step: "ageAssurance", strings: t, name: "verifyAge", onSent });
}
function KidSessionVerifyAgePending({ children }) {
  return /* @__PURE__ */ jsx4(Fragment, { children });
}
function KidSessionVerifyAgeFail({ children }) {
  return /* @__PURE__ */ jsx4(Fragment, { children });
}
function KidSessionVerifyAgePass({ children }) {
  return /* @__PURE__ */ jsx4(Fragment, { children });
}
function KidSessionVerifyAgeError({ children }) {
  return /* @__PURE__ */ jsx4(Fragment, { children });
}
function KidSessionVerifyAge({
  onSent,
  children
}) {
  const t = useKidStrings().verifyAge;
  const controller = useSessionVerifyAgeController();
  const getState = () => controller?.getState() ?? null;
  const state = useSyncExternalStore4(controller?.subscribe ?? (() => () => {
  }), getState, getState);
  const slots = collectSlots(children, {
    pending: KidSessionVerifyAgePending,
    fail: KidSessionVerifyAgeFail,
    pass: KidSessionVerifyAgePass,
    error: KidSessionVerifyAgeError
  });
  useEffect5(() => {
    controller?.start();
  }, [controller]);
  if (!controller || !state) return null;
  if (state.status !== "running") return /* @__PURE__ */ jsx4(Fragment, { children: slots[state.status] ?? null });
  if (state.step !== "email") return null;
  return /* @__PURE__ */ jsx4(
    ChallengeEmailForm,
    {
      strings: t,
      name: "verifyAge",
      setEmail: controller.setEmail,
      submit: controller.submit,
      onSent
    }
  );
}
function KidPermission({
  name,
  fallback = null,
  children
}) {
  const { can } = useKidPermission();
  return /* @__PURE__ */ jsx4(Fragment, { children: can(name) ? children : fallback });
}

// src/react/AgeGate.tsx
import { Fragment as Fragment2, jsx as jsx5, jsxs as jsxs2 } from "react/jsx-runtime";
function KidAgeGatePending({ children }) {
  return /* @__PURE__ */ jsx5(Fragment2, { children });
}
function KidAgeGateProhibited({ children }) {
  return /* @__PURE__ */ jsx5(Fragment2, { children });
}
function KidAgeGateFail({ children }) {
  return /* @__PURE__ */ jsx5(Fragment2, { children });
}
function KidAgeGatePass({ children }) {
  return /* @__PURE__ */ jsx5(Fragment2, { children });
}
function KidAgeGateError({ children }) {
  return /* @__PURE__ */ jsx5(Fragment2, { children });
}
var Capture = () => /* @__PURE__ */ jsxs2(Fragment2, { children: [
  /* @__PURE__ */ jsx5(KidSelectJurisdiction, {}),
  /* @__PURE__ */ jsx5(KidCollectAge, {}),
  /* @__PURE__ */ jsx5(KidAskAnAdult, {}),
  /* @__PURE__ */ jsx5(KidVerifyAge, {})
] });
function KidAgeGate({ children }) {
  const { status } = useAgeGateState();
  const slots = collectSlots(children, {
    pending: KidAgeGatePending,
    prohibited: KidAgeGateProhibited,
    fail: KidAgeGateFail,
    pass: KidAgeGatePass,
    error: KidAgeGateError
  });
  switch (status) {
    case "running":
      return /* @__PURE__ */ jsx5(Capture, {});
    case "pending":
      return /* @__PURE__ */ jsxs2(Fragment2, { children: [
        /* @__PURE__ */ jsx5(KidAskAnAdult, {}),
        slots.pending ?? null
      ] });
    case "prohibited":
      return /* @__PURE__ */ jsx5(Fragment2, { children: slots.prohibited ?? null });
    case "fail":
      return /* @__PURE__ */ jsx5(Fragment2, { children: slots.fail ?? null });
    case "pass":
      return /* @__PURE__ */ jsx5(Fragment2, { children: slots.pass ?? null });
    case "error":
      return /* @__PURE__ */ jsx5(Fragment2, { children: slots.error ?? null });
  }
}

// src/react/settings.tsx
import { useEffect as useEffect6, useRef as useRef5, useState as useState4 } from "react";
import { Switch, Text as Text2, TextInput as TextInput2, View as View2 } from "react-native";
import { Fragment as Fragment3, jsx as jsx6, jsxs as jsxs3 } from "react/jsx-runtime";
function isGrownupAsk(challenge, permissions) {
  if (challenge.challengeKind) return challenge.challengeKind === "parentalConsent";
  return challenge.permissions.length > 0 && challenge.permissions.every((name) => permissions.some((p) => p.name === name && p.managedBy === "GUARDIAN"));
}
function usePermissionName(name) {
  return useKidStrings().permissions[name]?.name ?? name;
}
function PlayerRow({ permission }) {
  const t = useKidStrings().settings;
  const el = useEl();
  const v = useKidVariables();
  const { change } = useKidPermissionSettings();
  const [busy, setBusy] = useState4(false);
  const [failed, setFailed] = useState4(false);
  const name = format(t.enabledLabel, { permission: usePermissionName(permission.name) });
  async function toggle(enabled) {
    setBusy(true);
    setFailed(false);
    try {
      const res = await change(permission.name, enabled);
      if (!res.ok) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return /* @__PURE__ */ jsxs3(View2, { style: el("row"), children: [
    /* @__PURE__ */ jsx6(Text2, { style: [el("label"), { flexShrink: 1 }], children: name }),
    /* @__PURE__ */ jsxs3(View2, { style: el("controlColumn"), children: [
      /* @__PURE__ */ jsxs3(View2, { style: [el("row"), { gap: 8 }], children: [
        /* @__PURE__ */ jsx6(Text2, { style: el("muted"), children: permission.enabled ? t.on : t.off }),
        /* @__PURE__ */ jsx6(
          Switch,
          {
            accessibilityLabel: name,
            value: permission.enabled,
            disabled: busy,
            onValueChange: (enabled) => void toggle(enabled),
            trackColor: { true: v.colorPrimary }
          }
        )
      ] }),
      failed ? /* @__PURE__ */ jsx6(AnnouncedAlert, { message: t.error }) : null
    ] })
  ] });
}
function VerifyAgeRow({ permission, disabled }) {
  const strings = useKidStrings();
  const t = strings.settings;
  const el = useEl();
  const { upgrade, challenge } = useKidPermissionSettings();
  const [step, setStep] = useState4("verify");
  const [failedCode, setFailedCode] = useState4();
  const email = useRef5("");
  const name = format(t.enabledLabel, { permission: usePermissionName(permission.name) });
  const mine = challenge.challengeKind === "ageAssurance" && challenge.permissions.includes(permission.name);
  const alert = verifyAgeAlert(challenge, permission.name, failedCode, strings.verifyAge, t);
  async function request(playerEmail) {
    setStep("sending");
    setFailedCode(void 0);
    const res = await upgrade([permission.name], playerEmail);
    const next = verifyAgeStep(res, playerEmail !== void 0);
    setStep(next.step);
    setFailedCode(next.failed);
    return res;
  }
  if (step === "sending")
    return /* @__PURE__ */ jsxs3(View2, { style: el("row"), children: [
      /* @__PURE__ */ jsx6(Text2, { style: [el("label"), { flexShrink: 1 }], children: name }),
      /* @__PURE__ */ jsx6(Text2, { style: el("muted"), children: strings.verifyAge.submitting })
    ] });
  if (mine && challenge.status === "pending")
    return /* @__PURE__ */ jsxs3(View2, { style: el("row"), children: [
      /* @__PURE__ */ jsx6(Text2, { style: [el("label"), { flexShrink: 1 }], children: name }),
      /* @__PURE__ */ jsx6(Text2, { style: el("muted"), children: t.verifying })
    ] });
  if (step === "email")
    return /* @__PURE__ */ jsx6(
      ChallengeEmailForm,
      {
        strings: strings.verifyAge,
        name: "verifyAge",
        setEmail: (value) => email.current = value,
        submit: () => request(email.current)
      }
    );
  return /* @__PURE__ */ jsxs3(View2, { style: el("row"), children: [
    /* @__PURE__ */ jsx6(Text2, { style: [el("label"), { flexShrink: 1 }], children: name }),
    /* @__PURE__ */ jsxs3(View2, { style: el("controlColumn"), children: [
      /* @__PURE__ */ jsx6(
        KidButton,
        {
          label: strings.verifyAge.title,
          accessibilityLabel: `${strings.verifyAge.title} ${name}`,
          elements: ["pill", "pillAsk"],
          disabled,
          onPress: () => void request()
        }
      ),
      alert ? /* @__PURE__ */ jsx6(AnnouncedAlert, { message: alert }) : null
    ] })
  ] });
}
function GuardianRow({
  permission,
  added,
  disabled,
  onToggle
}) {
  const t = useKidStrings().settings;
  const el = useEl();
  const name = format(t.enabledLabel, { permission: usePermissionName(permission.name) });
  return /* @__PURE__ */ jsxs3(View2, { style: el("row"), children: [
    /* @__PURE__ */ jsx6(Text2, { style: [el("label"), { flexShrink: 1 }], children: name }),
    permission.enabled ? /* @__PURE__ */ jsx6(Text2, { style: el("muted"), children: t.granted }) : /* @__PURE__ */ jsx6(
      KidButton,
      {
        label: added ? t.added : t.ask,
        accessibilityLabel: `${added ? t.added : t.ask} ${name}`,
        elements: ["pill", added ? "pillAdded" : "pillAsk"],
        disabled,
        onPress: onToggle
      }
    )
  ] });
}
function KidPermissionSettings() {
  const strings = useKidStrings();
  const t = strings.settings;
  const el = useEl();
  const v = useKidVariables();
  const { permissions, isLoaded, error, hasApproverEmail, upgrade, challenge } = useKidPermissionSettings();
  const refreshParentCode = useSettingsController().refreshParentCode;
  const [stagedNames, setStaged] = useState4([]);
  const [approverEmail, setApproverEmail] = useState4("");
  const codeEmail = useRef5("");
  const { askEmailed, askError } = useSettingsState();
  const [asking, setAsking] = useState4(false);
  const askingNow = useRef5(false);
  const grownupAsk = isGrownupAsk(challenge, permissions);
  useEffect6(() => {
    setStaged((s) => restage(challenge, grownupAsk, s));
  }, [challenge, grownupAsk]);
  useEffect6(() => {
    setStaged((s) => unstage(s, permissions));
  }, [permissions, stagedNames]);
  if (error && !isLoaded) return /* @__PURE__ */ jsx6(AnnouncedAlert, { message: t.error });
  if (!isLoaded) return null;
  const staged = unstage(stagedNames, permissions);
  const inFlight2 = inFlight(challenge);
  const toggle = (name) => setStaged((s) => s.includes(name) ? s.filter((n) => n !== name) : [...s, name]);
  const needsEmail = !hasApproverEmail && !inFlight2;
  const waiting2 = waiting(challenge);
  const retryEmail = waiting2 && challenge.parentCode !== null && hasApproverEmail && !askEmailed;
  async function ask() {
    const names = retryEmail ? challenge.permissions : staged;
    if (names.length === 0 || askingNow.current) return;
    askingNow.current = true;
    setStaged([]);
    setAsking(true);
    await upgrade(names, hasApproverEmail || !approverEmail ? void 0 : approverEmail);
    askingNow.current = false;
    setAsking(false);
  }
  const message = grownupMessage(
    grownupFailure(challenge, grownupAsk, askError !== null, permissions),
    hasApproverEmail,
    askError?.code,
    t,
    strings.askAnAdult
  );
  const ctaLabel = asking ? t.asking : waiting2 && !retryEmail ? t.waiting : t.askGrownup;
  return /* @__PURE__ */ jsxs3(Fragment3, { children: [
    permissions.filter((p) => p.managedBy !== "PROHIBITED").map(
      (p) => permissionRow(p) === "guardian" ? /* @__PURE__ */ jsx6(
        GuardianRow,
        {
          permission: p,
          added: isAdded(challenge, staged, p.name),
          disabled: inFlight2,
          onToggle: () => toggle(p.name)
        },
        p.name
      ) : permissionRow(p) === "verifyAge" ? /* @__PURE__ */ jsx6(VerifyAgeRow, { permission: p, disabled: inFlight2 || staged.length > 0 }, p.name) : /* @__PURE__ */ jsx6(PlayerRow, { permission: p }, p.name)
    ),
    staged.length > 0 || asking || waiting2 ? /* @__PURE__ */ jsxs3(View2, { style: el("askForm"), children: [
      needsEmail ? /* @__PURE__ */ jsxs3(Fragment3, { children: [
        /* @__PURE__ */ jsx6(Text2, { style: el("label"), children: strings.askAnAdult.title }),
        /* @__PURE__ */ jsx6(Text2, { style: el("muted"), children: strings.askAnAdult.description }),
        /* @__PURE__ */ jsx6(
          TextInput2,
          {
            style: el("input"),
            placeholderTextColor: v.colorTextMuted,
            accessibilityLabel: strings.askAnAdult.title,
            placeholder: strings.askAnAdult.emailPlaceholder,
            value: approverEmail,
            onChangeText: setApproverEmail,
            keyboardType: "email-address",
            autoCapitalize: "none",
            autoCorrect: false,
            autoComplete: "email",
            textContentType: "emailAddress"
          }
        )
      ] }) : null,
      /* @__PURE__ */ jsx6(
        KidButton,
        {
          label: ctaLabel,
          disabled: askDisabled(challenge, retryEmail, asking),
          onPress: () => void ask()
        }
      )
    ] }) : null,
    waiting2 && challenge.parentCode ? (
      // Keyed by request, so a code card's own refresh result never lands on a newer request's card.
      /* @__PURE__ */ jsx6(KidParentCode, { parentCode: challenge.parentCode, refresh: refreshParentCode }, challenge.challengeId)
    ) : null,
    waiting2 && challenge.parentCode && !hasApproverEmail && !askEmailed ? /* @__PURE__ */ jsxs3(Fragment3, { children: [
      /* @__PURE__ */ jsx6(OrDivider, {}),
      /* @__PURE__ */ jsx6(
        ChallengeEmailForm,
        {
          strings: strings.askAnAdult,
          name: "askAnAdult",
          setEmail: (value) => codeEmail.current = value,
          submit: () => upgrade(challenge.permissions, codeEmail.current)
        },
        challenge.challengeId
      )
    ] }) : null,
    message ? /* @__PURE__ */ jsx6(AnnouncedAlert, { message }) : null
  ] });
}
function KidSettings() {
  const t = useKidStrings().settings;
  const el = useEl();
  return /* @__PURE__ */ jsxs3(View2, { style: el("card", "settings"), children: [
    /* @__PURE__ */ jsx6(Text2, { accessibilityRole: "header", style: el("title"), children: t.title }),
    /* @__PURE__ */ jsx6(KidPermissionSettings, {})
  ] });
}

// src/version.ts
var SDK_VERSION = "1.1.0";
export {
  DEFAULT_STRINGS,
  JURISDICTIONS,
  KidAgeGate,
  KidAgeGateError,
  KidAgeGateFail,
  KidAgeGatePass,
  KidAgeGatePending,
  KidAgeGateProhibited,
  KidAskAnAdult,
  KidCollectAge,
  KidCoreProvider,
  KidError,
  KidPermission,
  KidPermissionSettings,
  KidSelectJurisdiction,
  KidSessionProvider,
  KidSessionVerifyAge,
  KidSessionVerifyAgeError,
  KidSessionVerifyAgeFail,
  KidSessionVerifyAgePass,
  KidSessionVerifyAgePending,
  KidSettings,
  KidSettingsProvider,
  KidVerifyAge,
  SDK_VERSION,
  useKidAgeGate,
  useKidChallenge,
  useKidJurisdictions,
  useKidPermission,
  useKidPermissionSettings,
  useKidSession,
  useKidStrings
};
//# sourceMappingURL=index.js.map