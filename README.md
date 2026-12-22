# `@k-id/core-expo`

The k-ID SDK for Expo apps on iOS, Android and the web. It adds an age gate with parental consent, adult age
verification, and a settings menu where players manage their permissions, as drop-in components, composable pieces, or
hooks for your own UI. It shares `@k-id/core-react`'s surface, names, and behavior; a web-only React app uses
`@k-id/core-react` instead.

Set it up with the [Expo guide](https://docs.k-id.com/kai/expo) on docs.k-id.com, and see the [Kai
overview](https://docs.k-id.com/kai/overview) for how Kai works.

## Keys and app ids

The SDK works with a test key (`kgp_test_...`) and a live key (`kgp_live_...`). k-ID answers only the apps listed on
the key in Kai, and the SDK names the app on each platform:

- **iOS:** the bundle id, and for a live key also your Apple Team ID. **Android:** the package name, and for a live key
  also the SHA-256 of your signing certificate. The SDK sends the id as `Kid-App-Id`; the `appId` prop on
  `<KidCoreProvider>` overrides it. Simulators and emulators work on a test key.
- **Web:** the page's origin, which the browser sends: protocol, host and port together.
- **Expo Go:** the app id is Expo Go's own, `host.exp.Exponent` on iOS and `host.exp.exponent` on Android. Register
  those while you develop in Expo Go. A development or release build sends your app's own bundle id or package name.

Verification happens in the browser, through the link k-ID emails; the SDK opens no browser or web view.

## Privacy

On iOS, the SDK's privacy manifest declares the data every app using it sends to k-ID: the player's age (Other Data
Types), their session id (User ID) and their jurisdiction (Coarse Location), all linked to the player, not used for
tracking, and for app functionality. When a challenge asks for an approver, the SDK also sends that approver's email
(the parent for consent, or the player for adult age verification), so add Email Address to your App Store privacy
label if your setup raises challenges.

## Declared Age Range and Play Age Signals

The age gate first asks the platform for the player's age range, with the jurisdiction's minimum, access and civil ages
as the age gates. When the player shares it, the range stands in for the age step and the player never sees it. Without
a range, or when the player declines, the gate asks for their age as usual. It is asked only from an app the platform
has verified (a live key that passed App Attest or Key Attestation), or from any app on a test key, and never when you
pass `age`. It needs the SDK's native module, so not in Expo Go.

- **iOS 26 and later:** Apple's Declared Age Range. The config plugin adds the
  `com.apple.developer.declared-age-range` entitlement it needs.
- **Android:** Google Play Age Signals. Play answers with your app's own age ranges if you set them on the Age signals
  page in Play Console, or with its default ranges. It answers only for an app installed from Google Play, or sideloaded
  on a device signed in as a license tester, and only where Play offers age signals. The gate also asks for the age
  after an error, on an unsupported device, or on `VERIFICATION_REQUIRED`, which means Play has not verified the
  player's age in a region where sharing it is mandatory. Your app is not told which one happened.
- **Web:** no platform gives an age range, so the gate asks for the age.

## Requirements

Tested with Expo SDK 58. On iOS it needs iOS 16.4 or later, Expo SDK 58's own minimum. A live key's attestation on
iOS and Android runs in the SDK's native module, so it needs a development or release build (`npx expo run:ios`,
`npx expo run:android`, or EAS Build); Expo Go runs everything else (see [Live keys](#live-keys)).

## Install

```sh
npx expo install @k-id/core-expo expo-crypto expo-application expo-secure-store
```

For the web, also run `npx expo install react-dom react-native-web`.

Then add the SDK's config plugin to your app config, which sets up App Attest and Declared Age Range for iOS:

```json
{ "expo": { "plugins": ["@k-id/core-expo"] } }
```

The plugin adds the App Attest and Declared Age Range entitlements to every iOS build, so for a build on a real iPhone the app's bundle ID needs both capabilities: turn on App Attest and Declared Age Range for it in your Apple Developer account (Certificates, Identifiers & Profiles), then make a new provisioning profile.

## Quick start

```tsx
import { KidCoreProvider, KidSessionProvider, KidAgeGate, KidAgeGatePass } from '@k-id/core-expo'

function Root() {
  return (
    <KidCoreProvider
      publishableKey="kgp_test_..."
      baseUrl="https://kai-api.test.k-id.com/fapi/v1"
      declare={{ permissions: [{ name: 'text-chat-public' }], supportEmail: 'help@...' }}
    >
      <KidSessionProvider jurisdiction="auto">
        <KidAgeGate>
          <KidAgeGatePass>
            <App />
          </KidAgeGatePass>
        </KidAgeGate>
      </KidSessionProvider>
    </KidCoreProvider>
  )
}
```

Later, on your options screen, a standing menu lets the player manage that session's permissions:

```tsx
import { KidSettingsProvider, KidSettings } from '@k-id/core-expo'

function Settings({ sessionId }: { sessionId: string }) {
  return (
    <KidSettingsProvider sessionId={sessionId}>
      <KidSettings />
    </KidSettingsProvider>
  )
}
```

## `<KidCoreProvider>` - app-level, wrap once

Holds the client and shared config.

- `publishableKey` - required string. Your k-ID publishable key, test or live; safe to ship in the app.
  The SDK binds its calls to the device: it creates a device key, mints a short-lived client token for it from k-ID,
  and signs every call with it. There is nothing to configure. On iOS and Android the key is kept in the Keychain or
  Keystore through `expo-secure-store`, so a relaunch reuses it; where the store can't be read it lasts as long as the
  launch. On the web it is a non-extractable key in the browser's IndexedDB, so a reload reuses it; where IndexedDB is
  unavailable it lasts as long as the page.
- `baseUrl` - required. The k-ID API URL Kai shows for your key: `https://kai-api.k-id.com/fapi/v1` for a live key,
  `https://kai-api.test.k-id.com/fapi/v1` for a test key. Calls must go straight to k-ID, not through a proxy on your
  own domain, because each call carries a proof signed for the exact k-ID URL it is sent to.
- `appId` - optional string. On iOS and Android, sent as `Kid-App-Id` in place of the app's own bundle id or package
  name. Not used on the web.
- `declare` - optional. A one-time integration manifest, applied while you use a test key (see
  [Declare](#declare-test-keys)).
- `appearance` - optional `Appearance` theme tokens. Omit for the defaults.
- `localization` - optional partial strings object, merged over the English defaults; override any widget copy or pass
  a locale (see [Localization](#localization)). Locale detection stays in your app.

## `<KidSessionProvider>` - wrap one age gate

One age-gate + consent flow. Every input is a declarative prop and all are optional; remounting the provider is the
reset.

- `jurisdiction` - an ISO 3166-1 alpha-2 country or ISO 3166-2 subdivision code (the supported ones are typed as
  `JurisdictionCode`). Three ways to run it:
  - a concrete code: used directly, no picker;
  - `"auto"`: resolved from the client IP server-side; if it can't be resolved the widget falls back to the
    jurisdiction picker;
  - omitted: the widget shows the picker up front.
- `age` - an `AgeSignal`: `{ dateOfBirth: 'YYYY-MM-DD' }` or `{ age: number }`. Provide it to skip age collection.
- `email` - the parent's email for consent, or the player's own email for adult age verification. Provide it to skip the
  ask-an-adult / verify-age step. The grownup's QR code and code still show.
- `challengeId` / `sessionId` - resume an in-flight flow (persist them from the callbacks below and pass them back on
  the next mount; see [Resume after a restart](#resume-after-a-restart)).
- `onChallenge(challengeId)` - fires once a challenge's email is sent; persist it for resume. A challenge shown only as
  a code is not reported and can't be resumed.
- `onSession(sessionId)` - fires once the session is established; persist it for resume.
- `onClaim(claimToken)` - fires once the age check has a result, passed or pending, with a one-time token for your
  backend.

## `<KidSettingsProvider>` - wrap the settings menu

The post-session scope: a standing menu where the player manages an established session's permissions, independent of
the age gate. Mount it on your options screen.

- `sessionId` - required string. The established session to manage (persist it from `onSession`).
- `challengeId` - optional string. Resume a pending settings challenge (persist it from `onChallenge` and pass it back
  on the next mount).
- `onChallenge(challengeId)` - fires once a settings challenge's email is sent; persist it for resume. A request shown
  only as a code is not reported and can't be resumed.

## Resume after a restart

The SDK keeps only its device key; it stores no session or challenge ids. Store the ids `onSession` and `onChallenge`
hand you, in whatever storage your app already uses, and pass them back as `sessionId` / `challengeId` on the next
launch. A returning player then skips the age gate, and a pending grownup ask picks up where it left off. Load them
before you mount the provider, which reads them once, when it mounts.

```tsx
<KidSessionProvider
  jurisdiction="auto"
  sessionId={saved.sessionId}
  challengeId={saved.challengeId}
  onSession={(sessionId) => save({ sessionId })}
  onChallenge={(challengeId) => save({ challengeId })}
>
```

`<KidSettingsProvider>` takes `challengeId` / `onChallenge` the same way, for an in-flight ask from the settings menu.

## Integration tiers

Three levels of control over the UI, across both surfaces - the age gate (`<KidSessionProvider>`) and the
permission-settings menu (`<KidSettingsProvider>`). Mix them freely.

Every widget fills its container's width - size your own wrapper to constrain it.

### Tier 1 - drop-in widgets

`<KidAgeGate>` is the all-in-one age gate: it renders the entire capture (jurisdiction, age, ask-an-adult, plus adult
age verification on an adults-only product) itself and swaps to the child slot matching the flow state:

```tsx
<KidAgeGate>
  <KidAgeGatePending>...</KidAgeGatePending> {/* consent requested, waiting on the parent */}
  <KidAgeGateProhibited>...</KidAgeGateProhibited> {/* under the minimum age for the jurisdiction */}
  <KidAgeGateFail>...</KidAgeGateFail> {/* consent denied or the challenge expired */}
  <KidAgeGateError>...</KidAgeGateError> {/* SDK/network error or rate limited; recover by remounting the provider */}
  <KidAgeGatePass>
    <App /> {/* the player passed */}
  </KidAgeGatePass>
</KidAgeGate>
```

The widget draws the capture UI itself, but for the pending/pass/fail/prohibited/error states it renders whatever you
put in the matching slot (and nothing if you leave one out) - so provide at least `<KidAgeGatePass>` to show your app on
success, and add the others to handle those states. While a parent's approval is pending, the grownup's QR code and code
show above your pending slot. There is no reset: recover from `error` by remounting `<KidSessionProvider>`. Prefer to
build your own screens? Skip the slots and drive it from `useKidAgeGate().status`.

`<KidSettings>` is the all-in-one permission menu, inside `<KidSettingsProvider>`: it lists the session's permissions
and runs the whole flow - player-managed permissions get an on/off control, guardian-managed ones are staged with a
tap and asked for together in one request, prohibited ones are hidden.

```tsx
<KidSettingsProvider sessionId={sessionId} onChallenge={persist}>
  <KidSettings />
</KidSettingsProvider>
```

`<KidPermission name fallback?>` gates a feature once the player is through the gate: it renders its children when
`name` is enabled for that player, else `fallback` (default: nothing). It reflects what the player may SEE - always
enforce the real capability server-side. (Headless equivalent: `useKidPermission()`, below.)

```tsx
<KidPermission name="<permission-name>" fallback={<FeatureDisabled />}>
  <FeatureEnabled />
</KidPermission>
```

### Tier 2 - composable pieces (our UI, you place it)

Drop these inside `<KidSessionProvider>`. Each is self-driving and self-suppressing: it renders only during its own
step, and does nothing once you pass the matching provider prop. The callbacks observe only; they never take over the flow.

- `<KidSelectJurisdiction onSelect?={(code: string) => void} />` - jurisdiction picker, a searchable list; options
  come from the bundled `JURISDICTIONS`. `onSelect` fires with the chosen ISO code.
- `<KidCollectAge methods?={('date-of-birth' | 'age-slider')[]} onSubmit?={(signal: AgeSignal) => void} />` -
  `methods` is your preferred order, intersected with what the jurisdiction approves (an unapproved input never
  renders); omit it to default to age-slider then date-of-birth. The date of birth is typed as `YYYY-MM-DD`. `onSubmit`
  fires with the collected `AgeSignal`.
- `<KidAskAnAdult onSent?={(info: { email: string }) => void} />` - the parent step (verified parental consent): a QR
  code and a code a grownup who is with the player can use on their own phone, and the parent-email form with a built-in
  send. The code stays until the grownup answers, even after the email goes out. `onSent` fires after the consent email
  goes out; a grownup who approves by QR code or code passes the gate without it.
- `<KidVerifyAge onSent?={(info: { email: string }) => void} />` - for an adults-only product: emails the player a
  link to verify their age on k-ID. `onSent` fires after the email goes out.

Once the player is through the gate, `<KidSessionVerifyAge onSent?>` verifies they are an adult (the civil age of
their jurisdiction) on that session, on any product, for example to open an adults-only space. Like `<KidAgeGate>`, it
draws the email form itself and renders whatever you put in the slot matching each outcome, and nothing for a slot you
leave out:

| State                                                                   | Renders                                                                |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| before the gate passes, and while it checks the session                 | nothing                                                                |
| the session is not yet a verified adult                                 | the email form (`onSent` fires once the link is sent)                  |
| link sent, waiting for the player to verify                             | `<KidSessionVerifyAgePending>`                                         |
| the session is a verified adult (straight away when it already was one) | `<KidSessionVerifyAgePass>`, and the session carries `ageVerification` |
| the player could not prove they are an adult                            | `<KidSessionVerifyAgeFail>`                                            |
| k-ID could not be reached or rate limited                               | `<KidSessionVerifyAgeError>`                                           |

Remounting `<KidSessionVerifyAge>` after a fail or error tries again with a new email.

```tsx
<KidSessionVerifyAge>
  <KidSessionVerifyAgePass>
    <AdultsSpace />
  </KidSessionVerifyAgePass>
  <KidSessionVerifyAgePending>
    <Text>Check your email to verify your age.</Text>
  </KidSessionVerifyAgePending>
  <KidSessionVerifyAgeFail>
    <Text>We could not verify your age.</Text>
  </KidSessionVerifyAgeFail>
</KidSessionVerifyAge>
```

For the settings menu, `<KidPermissionSettings />` (inside `<KidSettingsProvider>`) is the same permission list as
`<KidSettings>` without its surrounding block, to place inside your own screen.

### Tier 3 - headless (bring your own UI)

Hold each value in your own state and feed it as the matching `<KidSessionProvider>` prop; our components fill
anything you omit. Read and drive the flow with hooks:

- `useKidAgeGate()` -> `{ status, challengeId, challengeKind, sessionId, error, requirements, submit, parentCode,
  refreshParentCode }`. `requirements` carries the jurisdiction's `digitalConsentAge`, `civilAge`, `minimumAge` and
  `accessAge`. `status` is `'running' | 'pending' | 'pass' | 'prohibited' | 'fail' | 'error'`. `challengeKind` is
  `'parentalConsent'` when the email goes to a parent and `'ageAssurance'` when it goes to the player, or `null` before
  there is a challenge. `submit()` sends the challenge email (only after the check has produced a challenge) and is
  re-callable to re-send. `parentCode` is set from the moment the challenge exists until it is approved or ends, and is
  `null` after a resume; see [A grownup with the player](#a-grownup-with-the-player).
- `useKidSession()` -> `{ session, permissions, sessionId, isLoaded, ageVerification, verifyAge, refresh }`.
  `permissions` is a name -> enabled map; `ageVerification` is `{ verifiedAge, verifiedAt }` once the player has proven
  an age (`verifiedAge` counts birthdays since), else `null`; `refresh()` re-reads the session (cheap - an unchanged
  read 304s). The player is a verified adult when `ageVerification.verifiedAge >= requirements.civilAge`.
- `useKidSession().verifyAge` -> `{ status, step, challengeId, rawChallengeStatus, expiresAt, error, start, submit }` -
  the headless form of `<KidSessionVerifyAge>`, sharing its flow. `start()` checks the session (a no-op until the gate
  passes; after a fail or error it starts over with a fresh check); `status` is `'pass'` once the session's
  `ageVerification.verifiedAge` meets the jurisdiction's civil age, `'fail'` when it does not, and `'error'` when k-ID
  cannot be reached. While `step` is `'email'`, collect the player's email and call `submit(email)`; while `status` is
  `'pending'`, call it again to re-send.
- `useKidPermission()` -> `{ can(name), get(name) }` - the headless form of `<KidPermission>`. `get` returns the full
  `Permission` including `managedBy` (`PLAYER` | `GUARDIAN` | `PROHIBITED`), so you can explain a guardian-managed
  feature rather than just hide it.
- `useKidChallenge()` -> `{ challengeId, status, expiresAt }` - the raw challenge status, for a custom waiting screen.
  `expiresAt` is only set when the challenge has a deadline, like Indonesia's 24-hour consent window, and is `null`
  otherwise. Once it passes, the flow moves to `fail`; remount the provider to ask again.
- `useKidPermissionSettings()` (in `<KidSettingsProvider>`) -> `{ permissions, isLoaded, error, change,
  hasApproverEmail, upgrade, challenge, refreshParentCode, refresh }`. Branch each `permissions[]` entry on `managedBy`:
  `PLAYER` -> `change(name, enabled)` (opt-in/opt-out), except a `PLAYER` entry with a `verifiedAgeThreshold` that is
  off: ask for it on its own with `upgrade([name])`, which turns it on when the player's verified age already covers it
  and otherwise returns `invalid_request` because an age check is needed; call it again with the player's own email
  (never the grownup's), `upgrade([name], playerEmail)`, and k-ID emails the player a link to verify their age;
  `GUARDIAN` -> collect a set and `upgrade(names)` (one request, emailed to the player's grownup); `PROHIBITED` -> hide
  it. When `hasApproverEmail` is false, `upgrade(names)` without an email shows a code, and calling it again with an
  email, `upgrade(names, approverEmail)`, sends the request too; `<KidSettings>` does this for you.
  If the email fails for a request with a code, `upgrade` returns the error and the request stays pending with its
  code; call it again with the same permissions to retry the email.
  `challenge` (`{
  status, permissions, challengeId, challengeKind, parentCode }`) is the in-flight ask, for a custom waiting view;
  `parentCode` is set while it waits on the grownup and has a code (see [A grownup with the
  player](#a-grownup-with-the-player)); `challengeKind` is `'parentalConsent'` while it waits on the grownup and
  `'ageAssurance'` while it waits on the player's own age check, and `null` until known. `challenge.status` is
  `'error'` when the request fails to send, and `'fail'` when the challenge fails, expires, or passes with requested
  permissions still off. `change` / `upgrade` return `{ ok, error? }` (see [Errors](#errors)).

Two steps `<KidCollectAge>` / `<KidAskAnAdult>` handle for you in Tiers 1-2, you drive yourself here:

- Age input: `requirements.approvedAgeCollectionMethods` lists the inputs the jurisdiction allows (`null` until a
  jurisdiction is set). Render one and pass it as the `age` prop (`date-of-birth` -> `{ dateOfBirth }`, `age-slider`
  -> `{ age }`).
- Consent and adult verification: the `email` prop alone does not send. Once a challenge exists, set `email`, let it
  propagate, then call `submit()`.

#### A grownup with the player

A grownup who is with the player can approve on their own phone instead of waiting for the email. `parentCode`
(`useKidAgeGate().parentCode`, or `challenge.parentCode` in settings) is a `ParentCode`: `{ code, url, website,
expiresAt }`. To show it on your own screen:

- Draw a QR code from `url` exactly as given, with any QR library. Don't change it: its `s=qr` tag is how k-ID counts
  approvals that arrive by QR code.
- Show `code` and tell the grownup to type it at `website`.
- Check `expiresAt`. Once it has passed, call `refreshParentCode()` for a new code for the same request.

Keep offering the email too.

## Styling

`appearance.variables` carries the same tokens as web (`colorPrimary`, `colorOnPrimary`, `colorText`,
`colorTextMuted`, `colorSurface`, `colorSurfaceMuted`, `colorBorder`, `colorDanger`, `fontFamily`, `radius`) and
retheme every widget; pass only the ones you change. `radius` is a number, and `fontFamily` defaults to the platform's
system font. `appearance.elements` overrides one element, keyed by name, with a style object merged over the
default. There are no class names or stylesheet.

Element names, the `appearance.elements` keys: `card`, `title`, `label`, `input`, `button`, `muted`, `danger`, `row`,
`pill` (`pillAsk` / `pillAdded`), `askForm`, `controlColumn`, `parentCode`, `verifyAge`, and one per widget - `selectJurisdiction`,
`collectAge`, `askAnAdult`, `settings` (typed as `ElementName`, so your editor completes them).

```tsx
<KidCoreProvider
  publishableKey="kgp_test_..."
  baseUrl="https://kai-api.test.k-id.com/fapi/v1"
  appearance={{
    variables: { colorPrimary: '#7c5cff', radius: 8 },
    elements: { card: { maxWidth: 420 }, button: { paddingVertical: 14 } },
  }}
>
  <App />
</KidCoreProvider>
```

## Localization

The widgets render in English. Pass a locale from `@k-id/core-expo/localizations` to translate them:

```tsx
import { KidCoreProvider, KidSessionProvider, KidAgeGate, KidAgeGatePass } from '@k-id/core-expo'
import { jaJP } from '@k-id/core-expo/localizations'

function Root() {
  return (
    <KidCoreProvider publishableKey="kgp_test_..." baseUrl="https://kai-api.test.k-id.com/fapi/v1" localization={jaJP}>
      <KidSessionProvider jurisdiction="auto">
        <KidAgeGate>
          <KidAgeGatePass>
            <App />
          </KidAgeGatePass>
        </KidAgeGate>
      </KidSessionProvider>
    </KidCoreProvider>
  )
}
```

The locale also sets the language of the emails k-ID sends to the player or a parent, and of the k-ID page their link opens.

`getKidLocalization(tag)` picks the locale for the player's language tag (for example `getLocales()[0].languageTag`
from `expo-localization`), falling back to English. `KID_LOCALES` lists the supported locales.

To change individual strings, spread your own over a locale, per section. Keys are the `KidStrings` type; keep any
`{token}` placeholders.

```tsx
localization={{ ...jaJP, age: { ...jaJP.age, submit: 'OK' } }}
```

The jurisdiction picker follows the locale; `useKidJurisdictions()` returns the same translated list for a custom
picker. Country names are translated where the JavaScript engine has `Intl.DisplayNames`, and stay in English where it
does not. Permission names follow the locale too: `<KidSettings>` shows them, and a custom settings UI reads
`useKidStrings().permissions[name].name`, keyed by the `name` in [PERMISSIONS.md](./PERMISSIONS.md).

## Errors

Every client call surfaces failures through a `KidError`. It carries the HTTP `status`, a `code` from a closed set -
`'invalid_request' | 'unauthorized' | 'not_found' | 'rate_limited' | 'unavailable'` - a display-safe `message`, and
k-ID's own `rawCode`. Systemic failures throw it, and `useKidSession().refresh()` throws nothing else; user-recoverable ones (`submit`,
`change`, `upgrade`) return `{ ok: false, error }` instead. A `rate_limited` error carries `retryAfter`, the whole
seconds k-ID asked you to wait, when k-ID said, or, when k-ID rate limited the client token a call needed, the seconds
left before the SDK asks for one again; the SDK never retries it for you. The `error` of `useKidAgeGate()`,
`useKidSession().verifyAge` and `useKidPermissionSettings()` is the `KidError` behind `status: 'error'` (or a failed
settings load), or `null`: a k-ID API error as is, and any other failure, such as a dropped connection, as
`unavailable`. Full detail goes to the dev console. `submit()` returns `invalid_request` when called before a
challenge exists or without an email.

The error slots, `<KidAgeGateError>` and `<KidSessionVerifyAgeError>`, receive no props: read the error inside them
from `useKidAgeGate().error` or `useKidSession().verifyAge.error`. When the settings list fails to load,
`useKidPermissionSettings().error` is set; call its `refresh()` to load it again.

## Live keys

A live key also proves to k-ID that it is really your app calling, the same way the iOS, Android and web SDKs do:

- **iOS:** App Attest. It works on a real device, not the simulator; the config plugin sets the production App Attest
  entitlement it needs.
- **Android:** Key Attestation. It passes only for a build signed with a certificate you listed in Kai, on a device with
  a locked bootloader and verified boot.
- **Web:** reCAPTCHA Enterprise, run invisibly before the first call. If your page sets a Content Security Policy,
  allow:
  - `script-src`: `https://www.google.com/recaptcha/` `https://www.gstatic.com/recaptcha/`
  - `frame-src`: `https://www.google.com/recaptcha/` `https://recaptcha.google.com/recaptcha/`
  - `connect-src`: `https://www.google.com/recaptcha/`

When the check fails, for example a build signed with a certificate you haven't listed in Kai, or in Expo Go, which has
no native module, the mint gets basic trust and the SDK logs why to the dev console. Use a test key while developing.

## Declare (test keys)

The `declare` prop on `<KidCoreProvider>` is a one-time integration manifest: the capabilities the app uses (which
become its permission set - you never author permissions by hand), plus its legal links, icon and support email. What
parents read about the app's data is worked out in Kai, from these capabilities and a few questions Kai asks you
there. It applies only while you use a test key; a live key skips it.

```tsx
<KidCoreProvider
  publishableKey="kgp_test_..."
  baseUrl="https://kai-api.test.k-id.com/fapi/v1"
  declare={{
    permissions: [{ name: 'text-chat-public' }], // one { name } per capability the app uses
    privacyPolicyUrl: 'https://...',
    termsOfServiceUrl: 'https://...',
    iconUrl: 'https://...', // a public https link
    supportEmail: 'help@...',
  }}
>
  <App />
</KidCoreProvider>
```

`permissions` and `supportEmail` are required. Every other field is optional: leave it out to keep what k-ID already
has, set it to `null` (or empty) to clear it, or set a value to replace it.

- `permissions` - required array of `{ name }`. `name` must be a k-ID capability, typed as `PermissionName`; an
  unknown name is rejected (the call fails naming the offending permission). The full catalog of `name`s, labels, and
  descriptions is in [`PERMISSIONS.md`](./PERMISSIONS.md).
- `privacyPolicyUrl` / `termsOfServiceUrl` - optional http(s) URLs. `null` resets one to k-ID's default link.
- `iconUrl` - optional app icon, a PNG or JPEG up to 5MB. A public https link is sent for k-ID to fetch; a dev server
  URL, while you develop, is read by the SDK and sent inline. A bundled image isn't read in an Android release build.
  `null` removes it.
- `supportEmail` - required email address that k-ID's emails give players and parents to contact for help. A missing,
  empty or invalid address is rejected, and the call fails naming `supportEmail`. Getting a live key also needs your
  own privacy and terms links and an icon.
