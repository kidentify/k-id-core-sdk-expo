# Changelog

## 1.1.0

- A grownup who is with the player can approve on their own phone: `<KidAskAnAdult>` and `<KidSettings>` show a QR code and a code above the email form. Apps with their own screens read `parentCode` and call `refreshParentCode()` from `useKidAgeGate()` and `useKidPermissionSettings()`.
- `upgrade(names)` without an email, when the player has no linked grownup, shows a code instead of failing; calling it again with an email sends the request too.
- If that email fails, the request stays pending with its code, and asking again with the same permissions retries it.
- The code card shows the QR code, then the website, then the code in large spaced letters, with "Or" between it and the email card. The visible "Code:" label is gone; screen readers still hear it. The code is a new `parentCode` element for `appearance.elements`.

## 1.0.1

- **Breaking:** `SettingsChallengeStatus` has a new `fail` value for a sent request that failed, expired, wasn't approved, or passed with an asked permission still off. `error` now only means the request couldn't be sent.
- `<KidSettings>` shows why a request failed, such as "We could not verify your age.", in every locale and to screen readers.
- Updated Google Play Age Signals from 0.0.4 to 0.0.6. A device Play reports as unsupported gets the age gate, as with any other Age Signals error.

## 1.0.0

First public release.

- Age gate with parent consent: `<KidAgeGate>` collects the player's age and jurisdiction, and asks a parent for consent when the player needs it.
- Adults-only age verification: `<KidVerifyAge>` verifies that the player is an adult on a product that only allows adults, and `<KidSessionVerifyAge>` checks it later on any product.
- Permissions and settings: `<KidSettings>` lets the player manage their permissions and ask a grownup to turn on more.
- Verify age for age-threshold features: a feature with a minimum age turns on only after the player verifies their age. `<KidSettings>` sends them the check, and `upgrade()` does it from your own UI.
- Error codes: every failure is a `KidError` with a fixed set of codes, including `rate_limited` with `retryAfter`, the seconds to wait before trying again.
- Runs on iOS, Android and the web, with App Attest, Key Attestation or reCAPTCHA on a live key, and Apple's Declared Age Range or Google Play Age Signals where the platform offers them.
