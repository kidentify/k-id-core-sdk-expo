// ../core-sdk-js/src/clientTrust.ts
var webCrypto = {
  sha256: async (data) => new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(data))),
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length))
};
var encoder = new TextEncoder();
function base64url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function htu(url) {
  let parsed;
  try {
    const target = new URL(url);
    parsed = typeof target.origin === "string" && typeof target.pathname === "string" ? `${target.origin}${target.pathname}` : null;
  } catch {
    parsed = null;
  }
  if (parsed) return parsed;
  const match = /^([a-z][a-z\d+.-]*:\/\/[^/?#]+)([^?#]*)/i.exec(url);
  if (!match) throw new TypeError(`Not an absolute URL: ${url}`);
  return `${match[1].toLowerCase()}${match[2] || "/"}`;
}
function jwkThumbprint(jwk, hash) {
  return hash.sha256(encoder.encode(`{"crv":"${jwk.crv}","kty":"${jwk.kty}","x":"${jwk.x}","y":"${jwk.y}"}`));
}
async function createDPoPProof(key, method, url, extra = {}, hash = webCrypto) {
  const header = { typ: "dpop+jwt", alg: "ES256", jwk: key.publicJwk };
  const claims = {
    htm: method,
    htu: htu(url),
    iat: Math.floor(Date.now() / 1e3),
    jti: base64url(hash.randomBytes(16))
  };
  if (extra.nonce) claims.nonce = extra.nonce;
  if (extra.accessToken) claims.ath = base64url(await hash.sha256(encoder.encode(extra.accessToken)));
  const signingInput = `${base64url(encoder.encode(JSON.stringify(header)))}.${base64url(encoder.encode(JSON.stringify(claims)))}`;
  return `${signingInput}.${base64url(await key.sign(encoder.encode(signingInput)))}`;
}
var EXPIRY_MARGIN_MS = 6e4;
var MINT_COOLDOWN_MS = 6e4;
var ClientTrust = class {
  constructor(send, resolveUrl, keys, botCheck, attestation, hash = webCrypto) {
    this.send = send;
    this.resolveUrl = resolveUrl;
    this.keys = keys;
    this.botCheck = botCheck;
    this.attestation = attestation;
    this.hash = hash;
  }
  send;
  resolveUrl;
  keys;
  botCheck;
  attestation;
  hash;
  token = null;
  minting = null;
  nextMintAt = 0;
  // Null when the last mint failed before reaching k-ID (no device key, no bot check), or did not fail.
  failure = null;
  async headers(method, path) {
    const token = await this.current();
    if (!token) return {};
    try {
      const key = await this.keys.getKey();
      const proof = await createDPoPProof(
        key,
        method,
        this.resolveUrl(path),
        { accessToken: token.clientToken },
        this.hash
      );
      return { "Kid-Client": token.clientToken, DPoP: proof };
    } catch {
      return {};
    }
  }
  /** The token step's failure that leaves calls without a token, with a 429's `retryAfter` as the seconds left
   * before the next mint; null when there is none. */
  tokenFailure() {
    const failure = this.failure;
    if (failure?.status !== 429) return failure;
    return { ...failure, retryAfter: Math.max(1, Math.ceil((this.nextMintAt - Date.now()) / 1e3)) };
  }
  invalidate() {
    this.token = null;
  }
  async trustLevel() {
    return (await this.current())?.trustLevel ?? null;
  }
  async current() {
    if (this.token && Date.parse(this.token.expiresAt) - EXPIRY_MARGIN_MS > Date.now()) return this.token;
    if (Date.now() < this.nextMintAt) return null;
    this.minting ??= this.mint().then((token) => {
      const retryAfter = this.failure?.retryAfter;
      if (!token) this.nextMintAt = Date.now() + (retryAfter !== void 0 ? retryAfter * 1e3 : MINT_COOLDOWN_MS);
      return token;
    }).finally(() => {
      this.minting = null;
    });
    this.token = await this.minting;
    return this.token;
  }
  async mint() {
    this.failure = null;
    try {
      const key = await this.keys.getKey();
      const challenge = await this.send("/client/challenge", { method: "POST", headers: {} });
      if (!challenge.ok) {
        this.failure = challenge;
        return null;
      }
      const nonce = challenge.data.nonce;
      if (typeof nonce !== "string") return null;
      const platform = this.attestation?.platform ?? "web";
      const evidence = this.attestation?.evidence;
      const body = (evidence && await evidence(
        await this.hash.sha256(
          encoder.encode(`${nonce}.${base64url(await jwkThumbprint(key.publicJwk, this.hash))}`)
        )
      )) ?? { platform };
      const hint = challenge.data.botCheck;
      if (hint && platform === "web") {
        if (!this.botCheck) return null;
        body.botCheckToken = await this.botCheck.token(hint);
      }
      const proof = await createDPoPProof(key, "POST", this.resolveUrl("/client/attest"), { nonce }, this.hash);
      const attest = await this.send("/client/attest", { method: "POST", headers: { DPoP: proof }, body });
      if (!attest.ok) {
        this.failure = attest;
        return null;
      }
      const token = attest.data;
      this.attestation?.minted?.(body, token.trustLevel === "verified");
      return token;
    } catch {
      return null;
    }
  }
};

// ../core-sdk-js/src/declareIcon.ts
var LOCAL_HOST = /^(localhost|.*\.localhost|.*\.local|.*\.test|\[.*\]|\d+\.\d+\.\d+\.\d+)$/i;
function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(bin);
}
async function declaredIconUrl(iconUrl, fetchImpl, base) {
  if (iconUrl.startsWith("data:") || iconUrl.trim() === "") return iconUrl;
  let url;
  try {
    url = new URL(iconUrl, base);
  } catch {
    return iconUrl;
  }
  if (url.protocol === "https:" && !LOCAL_HOST.test(url.hostname)) return url.href;
  const res = await fetchImpl(url.href);
  if (!res.ok) throw new Error(`Could not read the app icon at ${url.href} (${res.status}).`);
  const blob = await res.blob();
  return `data:${blob.type || "application/octet-stream"};base64,${toBase64(new Uint8Array(await blob.arrayBuffer()))}`;
}

// ../core-sdk-js/src/sse.ts
function createSseParser(onEvent) {
  let buffer = "";
  let event = "";
  let data = [];
  let retryMs;
  function line(text) {
    if (text === "") {
      if (data.length > 0) onEvent({ event: event || "message", data: data.join("\n") });
      event = "";
      data = [];
      return;
    }
    if (text.startsWith(":")) return;
    const colon = text.indexOf(":");
    const field = colon < 0 ? text : text.slice(0, colon);
    let value = colon < 0 ? "" : text.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") data.push(value);
    else if (field === "retry" && /^\d+$/.test(value)) retryMs = Number(value);
  }
  return {
    push(chunk) {
      buffer += chunk;
      let start = 0;
      for (let i = 0; i < buffer.length; i++) {
        const c = buffer[i];
        if (c !== "\n" && c !== "\r") continue;
        if (c === "\r" && i === buffer.length - 1) break;
        line(buffer.slice(start, i));
        if (c === "\r" && buffer[i + 1] === "\n") i++;
        start = i + 1;
      }
      buffer = buffer.slice(start);
    },
    get retryMs() {
      return retryMs;
    }
  };
}

// ../core-sdk-js/src/client.ts
var RAW_ERROR_TO_CODE = {
  NOT_FOUND: "not_found",
  UNAUTHORIZED: "unauthorized",
  TOO_MANY_REQUESTS: "rate_limited",
  INVALID_INPUT: "invalid_request",
  INVALID_EMAIL: "invalid_request",
  AGE_CONFLICT: "invalid_request",
  CLIENT_TOKEN_INVALID: "unauthorized",
  FEATURE_DISABLED: "unavailable",
  CANNOT_RESOLVE_JURISDICTION: "unavailable",
  INTERNAL_ERROR: "unavailable",
  UNKNOWN: "unavailable"
};
function toKidErrorCode(rawCode, status) {
  if (rawCode && rawCode in RAW_ERROR_TO_CODE) return RAW_ERROR_TO_CODE[rawCode];
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404) return "not_found";
  if (status >= 400 && status < 500) return "invalid_request";
  return "unavailable";
}
var DEFAULT_ERROR_MESSAGES = {
  invalidRequest: "The request was invalid.",
  invalidAgeSignal: "Provide a valid date of birth or age.",
  invalidJurisdiction: "Unknown or invalid jurisdiction code.",
  ageConflict: "The platform age signal conflicts with the provided age.",
  challengeIdRequired: "A challenge id is required.",
  challengeResolved: "This challenge is already resolved; no email can be sent.",
  emailMismatch: "The email address doesn't match this challenge's approver, or is required.",
  permissionNotChangeable: "That permission can't be changed here.",
  unauthorizedKey: "Invalid or unrecognized publishable key.",
  unauthorizedOrigin: "This origin isn't allowed for your publishable key.",
  unauthorizedApp: "This app isn't allowed to use your publishable key.",
  sessionNotFound: "Session not found.",
  challengeNotFound: "Challenge not found.",
  rateLimited: "Too many requests. Please wait and try again.",
  serverError: "Something went wrong on our side. Please try again.",
  featureDisabled: "This feature isn't enabled for this product."
};
var INVALID_INPUT_SUBCASES = [
  { test: /invalid jurisdiction/i, key: "invalidJurisdiction" },
  { test: /dateofbirth|date of birth/i, key: "invalidAgeSignal" },
  { test: /challenge id must be provided/i, key: "challengeIdRequired" },
  { test: /completed challenge/i, key: "challengeResolved" }
];
function resolveErrorMessage(rawCode, rawMessage, status, keys, msgs) {
  switch (rawCode) {
    case "AGE_CONFLICT":
      return msgs.ageConflict;
    case "INVALID_EMAIL":
      return msgs.emailMismatch;
    case "FEATURE_DISABLED":
      return msgs.featureDisabled;
    case "TOO_MANY_REQUESTS":
      return msgs.rateLimited;
    case "UNAUTHORIZED":
      return status === 403 ? msgs[keys.forbidden ?? "unauthorizedOrigin"] : msgs.unauthorizedKey;
    case "INTERNAL_ERROR":
      return msgs.serverError;
    case "NOT_FOUND":
      return msgs[keys.notFound ?? "sessionNotFound"];
  }
  if (status === 429) return msgs.rateLimited;
  if (status === 401 || status === 403)
    return status === 403 ? msgs[keys.forbidden ?? "unauthorizedOrigin"] : msgs.unauthorizedKey;
  if (status >= 500 || status === 0) return msgs.serverError;
  const subcase = rawMessage ? INVALID_INPUT_SUBCASES.find((s) => s.test.test(rawMessage)) : void 0;
  return msgs[subcase?.key ?? keys.invalid ?? "invalidRequest"];
}
var KidError = class extends Error {
  constructor(status, code, message, rawCode, retryAfter) {
    super(message);
    this.status = status;
    this.code = code;
    this.rawCode = rawCode;
    this.retryAfter = retryAfter;
    this.name = "KidError";
  }
  status;
  code;
  rawCode;
  retryAfter;
};
function localKidError(code) {
  return new KidError(0, code, DEFAULT_ERROR_MESSAGES.invalidRequest, void 0);
}
function toKidError(e) {
  return e instanceof KidError ? e : new KidError(0, "unavailable", DEFAULT_ERROR_MESSAGES.serverError, void 0);
}
var retryAfterByBody = /* @__PURE__ */ new WeakMap();
function parseRetryAfter(header) {
  const value = header?.trim();
  if (!value || !/^\d+$/.test(value)) return void 0;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) ? seconds : void 0;
}
function fetchEventStream(doFetch) {
  return async (url, headers, signal, onHeaders, onText) => {
    const r = await doFetch(url, { method: "GET", headers, signal });
    const contentType = r.headers.get("content-type");
    onHeaders(r.status, r.body ? contentType : null);
    if (!r.ok || !r.body || !contentType?.startsWith("text/event-stream")) {
      return { status: r.status, text: JSON.stringify(await r.json().catch(() => ({}))) };
    }
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      onText(decoder.decode(value, { stream: true }));
    }
    onText(decoder.decode());
    return { status: r.status, text: "" };
  };
}
function bearer(key) {
  return key ? { Authorization: `Bearer ${key}` } : {};
}
function createClient(options = {}) {
  const baseUrl = (options.baseUrl ?? "/fapi/v1").replace(/\/+$/, "");
  const doFetch = options.fetchImpl ?? fetch.bind(globalThis);
  const openEventStream = options.eventStream ?? fetchEventStream(doFetch);
  const hash = options.crypto ?? (globalThis.crypto?.subtle ? webCrypto : null);
  function kidError(status, data, keys = {}) {
    const code = toKidErrorCode(data.error, status);
    return new KidError(
      status,
      code,
      resolveErrorMessage(
        data.error,
        data.errorMessage,
        status,
        { forbidden: options.forbidden, ...keys },
        DEFAULT_ERROR_MESSAGES
      ),
      data.error,
      code === "rate_limited" ? retryAfterByBody.get(data) : void 0
    );
  }
  async function send(path, init) {
    let r;
    try {
      r = await doFetch(`${baseUrl}${path}`, {
        method: init.method,
        headers: {
          ...init.method === "POST" ? { "Content-Type": "application/json" } : {},
          ...bearer(options.publishableKey),
          ...options.headers,
          ...init.headers
        },
        ...init.method === "POST" ? { body: JSON.stringify(init.body ?? {}) } : {}
      });
    } catch {
      return { ok: false, status: 0, data: {}, etag: null };
    }
    const data = await r.json().catch(() => ({}));
    const retryAfter = r.status === 429 ? parseRetryAfter(r.headers?.get?.("retry-after")) : void 0;
    if (retryAfter !== void 0 && data && typeof data === "object") retryAfterByBody.set(data, retryAfter);
    return { ok: r.ok, status: r.status, data, etag: r.headers?.get?.("etag") ?? null, retryAfter };
  }
  const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(baseUrl);
  const clientTrust = options.publishableKey && options.deviceKeys && hash ? new ClientTrust(
    (path, init) => send(path, init),
    (path) => absolute ? `${baseUrl}${path}` : new URL(`${baseUrl}${path}`, options.baseURI?.()).href,
    options.deviceKeys,
    options.botCheck,
    options.attestation,
    hash
  ) : null;
  function tokenFailure(status, trust) {
    const failure = status === 401 && Object.keys(trust).length === 0 ? clientTrust?.tokenFailure() : null;
    if (!failure) return null;
    const data = { ...failure.data };
    if (failure.retryAfter !== void 0) retryAfterByBody.set(data, failure.retryAfter);
    return { ok: false, status: failure.status, data, etag: null, retryAfter: failure.retryAfter };
  }
  async function trusted(path, init) {
    const attempt = async () => {
      const trust = clientTrust ? await clientTrust.headers(init.method, path) : {};
      const sent = await send(path, {
        method: init.method,
        body: init.body,
        headers: { ...init.headers ?? {}, ...trust }
      });
      return tokenFailure(sent.status, trust) ?? sent;
    };
    const first = await attempt();
    if (!clientTrust || first.data?.error !== "CLIENT_TOKEN_INVALID") return first;
    clientTrust.invalidate();
    return attempt();
  }
  async function post(path, body) {
    return trusted(path, { method: "POST", body });
  }
  async function get(path, headers = {}) {
    return trusted(path, { method: "GET", headers });
  }
  return {
    async ageGateCheck(age, jurisdiction, platformAgeSignal) {
      const body = {
        ...age,
        ...jurisdiction ? { jurisdiction } : {},
        ...platformAgeSignal ? { platformAgeSignal } : {}
      };
      const { ok, status, data } = await post(
        "/age-gate/check",
        body
      );
      if (!ok) throw kidError(status, data, { invalid: "invalidAgeSignal" });
      return data;
    },
    // The server trusts a platform age signal only from an iOS app: any on a test key, an App Attest verified one on a
    // live key.
    async platformAgeSignalTrusted() {
      if (!options.platformAgeSignal || !clientTrust) return false;
      const trustLevel = await clientTrust.trustLevel();
      if (trustLevel === null) return false;
      return !options.publishableKey?.startsWith("kgp_live_") || trustLevel === "verified";
    },
    ...options.platformAgeSignal ? { platformAgeSignal: options.platformAgeSignal } : {},
    async getRequirements(jurisdiction) {
      const query = jurisdiction ? `?jurisdiction=${encodeURIComponent(jurisdiction)}` : "";
      const { ok, status, data } = await get(
        `/age-gate/get-requirements${query}`
      );
      if (!ok) throw kidError(status, data, { invalid: "invalidJurisdiction" });
      return data;
    },
    async sessionGet(sessionId, etag) {
      const {
        ok,
        status,
        data,
        etag: responseEtag
      } = await get(
        `/session/get?sessionId=${encodeURIComponent(sessionId)}`,
        etag ? { "If-None-Match": etag } : {}
      );
      if (status === 304) return { session: null, etag: etag ?? null, notModified: true };
      if (!ok) {
        const err = kidError(status, data, { notFound: "sessionNotFound" });
        if (err.code === "not_found") return { session: null, etag: null, notModified: false, notFound: err };
        throw err;
      }
      return { session: data, etag: data.etag ?? responseEtag, notModified: false };
    },
    async challengeGetStatus(challengeId) {
      const { ok, status, data } = await get(
        `/challenge/get-status?challengeId=${encodeURIComponent(challengeId)}`
      );
      if (!ok) throw kidError(status, data, { notFound: "challengeNotFound" });
      return data;
    },
    async challengeStream(challengeId, onStatus, signal) {
      const path = `/challenge/stream?challengeId=${encodeURIComponent(challengeId)}`;
      const parser = createSseParser(({ event, data }) => {
        if (event !== "status") return;
        let status;
        try {
          status = JSON.parse(data);
        } catch {
          return;
        }
        onStatus(status);
      });
      let streaming = false;
      let trust = {};
      const open = async () => {
        streaming = false;
        trust = clientTrust ? await clientTrust.headers("GET", path) : {};
        const headers = { Accept: "text/event-stream", ...bearer(options.publishableKey), ...options.headers, ...trust };
        return openEventStream(
          `${baseUrl}${path}`,
          headers,
          signal,
          (status, contentType) => {
            streaming = status >= 200 && status < 300 && !!contentType?.startsWith("text/event-stream");
          },
          (text) => {
            if (streaming) parser.push(text);
          }
        );
      };
      const refused = (res2) => {
        const failure = tokenFailure(res2.status, trust);
        if (failure) return kidError(failure.status, failure.data, { notFound: "challengeNotFound" });
        let data = {};
        try {
          data = JSON.parse(res2.text);
        } catch {
        }
        return kidError(res2.status, data, { notFound: "challengeNotFound" });
      };
      let res;
      try {
        res = await open();
        if (res.status >= 400) {
          const err = refused(res);
          if (!clientTrust || err.rawCode !== "CLIENT_TOKEN_INVALID") throw err;
          clientTrust.invalidate();
          res = await open();
        }
      } catch (e) {
        if (e instanceof KidError) throw e;
        if (streaming) return { closed: false };
        throw kidError(0, {});
      }
      if (res.status >= 400) throw refused(res);
      if (!streaming) throw kidError(0, {});
      return { closed: true, ...parser.retryMs !== void 0 ? { retryMs: parser.retryMs } : {} };
    },
    async challengeSendEmail(challengeId, email) {
      const locale = options.locale?.();
      const body = {
        challengeId,
        ...email ? { email } : {},
        ...locale ? { locale } : {}
      };
      const { ok, status, data } = await post("/challenge/send-email", body);
      if (ok) return { ok: true };
      return {
        ok: false,
        error: kidError(status, data, { notFound: "challengeNotFound", invalid: "challengeResolved" })
      };
    },
    async challengeGenerateOtp(challengeId) {
      const body = { challengeId };
      const { ok, status, data } = await post("/challenge/generate-otp", body);
      if (!ok) return { ok: false, error: kidError(status, data, { notFound: "challengeNotFound" }) };
      return {
        ok: true,
        otp: { oneTimePassword: data.oneTimePassword, otpExpiresAt: data.otpExpiresAt, url: data.url }
      };
    },
    async challengeInviteParent(sessionId, parentEmail, playerName) {
      const body = { sessionId, parentEmail, ...playerName ? { playerName } : {} };
      const { ok, status, data } = await post(
        "/challenge/invite-parent",
        body
      );
      if (!ok) throw kidError(status, data, { notFound: "sessionNotFound" });
      return data;
    },
    async sessionChange(sessionId, name, enabled) {
      const body = { sessionId, name, enabled };
      const { ok, status, data } = await post(
        "/session/change",
        body
      );
      if (ok) return { ok: true, session: data };
      return {
        ok: false,
        error: kidError(status, data, { notFound: "sessionNotFound", invalid: "permissionNotChangeable" })
      };
    },
    async sessionUpgrade(sessionId, permissionNames) {
      const body = {
        sessionId,
        requestedPermissions: permissionNames.map((name) => ({ name }))
      };
      const { ok, status, data } = await post(
        "/session/upgrade",
        body
      );
      if (!ok) throw kidError(status, data, { notFound: "sessionNotFound" });
      return { session: data.session, challenge: data.challenge ?? null };
    },
    async sessionVerifyAge(sessionId) {
      const body = { sessionId };
      const { ok, status, data } = await post("/session/verify-age", body);
      if (!ok) throw kidError(status, data, { notFound: "sessionNotFound" });
      return { status: data.status, challenge: data.challenge ?? null };
    },
    async declare(input) {
      let iconUrl = input.iconUrl;
      if (iconUrl) {
        try {
          iconUrl = options.readIcon ? await options.readIcon(iconUrl) : await declaredIconUrl(iconUrl, doFetch, options.baseURI?.());
        } catch (e) {
          throw new KidError(
            0,
            "invalid_request",
            e instanceof Error ? e.message : "Could not read the app icon.",
            void 0
          );
        }
      }
      const body = {
        permissions: input.permissions,
        ...input.privacyPolicyUrl !== void 0 ? { privacyPolicyUrl: input.privacyPolicyUrl } : {},
        ...input.termsOfServiceUrl !== void 0 ? { termsOfServiceUrl: input.termsOfServiceUrl } : {},
        ...iconUrl !== void 0 ? { iconUrl } : {},
        supportEmail: input.supportEmail
      };
      const { ok, status, data } = await post("/declare", body);
      if (!ok) {
        const code = toKidErrorCode(data.error, status);
        throw new KidError(
          status,
          code,
          data.errorMessage ?? data.error ?? "Declare failed.",
          data.error,
          code === "rate_limited" ? retryAfterByBody.get(data) : void 0
        );
      }
    }
  };
}

// ../core-sdk-js/src/localization/locales/en.json
var en_default = {
  jurisdiction: {
    label: "Where are you located?",
    placeholder: "Select your location",
    submit: "Continue",
    subdivisionName: "{country} ({subdivision})"
  },
  age: {
    dateOfBirthLabel: "Your date of birth",
    ageLabel: "How old are you? ({age})",
    submit: "Continue"
  },
  askAnAdult: {
    title: "A grownup needs to say yes",
    description: "Enter their email and we will send them a request to approve your access.",
    emailPlaceholder: "grownup@example.com",
    submit: "Send the request",
    submitting: "Sending...",
    error: "We could not send the request. Please try again.",
    invalidEmail: "We could not send the request. Check the address and try again.",
    codeTitle: "Is your grownup with you?",
    codeDescription: "Ask them to scan this QR code.",
    codeWebsite: "Or go to {website} and enter this code:",
    codeLabel: "Code",
    qrCodeScreenReaderLabel: "QR code for your grownup to scan",
    codeExpiredDescription: "This code has expired.",
    refreshCode: "Get a new code",
    refreshingCode: "Getting a new code...",
    refreshCodeError: "We could not get a new code. Please try again.",
    or: "Or"
  },
  verifyAge: {
    title: "Verify your age",
    description: "Enter your email and we will send you a link to verify your age.",
    emailPlaceholder: "you@example.com",
    submit: "Send the link",
    submitting: "Sending...",
    error: "We could not send the link. Please try again.",
    invalidEmail: "We could not send the link. Check the address and try again."
  },
  settings: {
    title: "Permissions",
    enabledLabel: "{permission}",
    on: "On",
    off: "Off",
    ask: "Ask",
    added: "Added",
    granted: "Granted",
    askGrownup: "Ask your grownup",
    asking: "Asking your grownup",
    waiting: "Waiting for your grownup to approve",
    verifying: "Check your email to verify your age",
    error: "Something went wrong. Please try again.",
    ageCheckFailed: "We could not verify your age.",
    grownupDeclined: "Your grownup did not approve this request."
  },
  subdivisions: {
    "AU-ACT": "Australian Capital Territory",
    "AU-NSW": "New South Wales",
    "AU-NT": "Northern Territory",
    "AU-QLD": "Queensland",
    "AU-SA": "South Australia",
    "AU-TAS": "Tasmania",
    "AU-VIC": "Victoria",
    "AU-WA": "Western Australia",
    "CA-AB": "Alberta",
    "CA-BC": "British Columbia",
    "CA-MB": "Manitoba",
    "CA-NB": "New Brunswick",
    "CA-NS": "Nova Scotia",
    "CA-ON": "Ontario",
    "CA-QC": "Quebec",
    "CA-SK": "Saskatchewan",
    "PS-GZA": "Gaza Strip",
    "PS-WBK": "West Bank",
    "AE-AZ": "Abu Dhabi",
    "AE-AJ": "Ajman",
    "AE-DU": "Dubai",
    "AE-FU": "Fujairah",
    "AE-RK": "Ras al-Khaimah",
    "AE-SH": "Sharjah",
    "AE-UQ": "Umm al-Quwain",
    "GB-SCT": "Scotland",
    "US-AL": "Alabama",
    "US-AK": "Alaska",
    "US-AS": "American Samoa",
    "US-AZ": "Arizona",
    "US-AR": "Arkansas",
    "US-CA": "California",
    "US-CO": "Colorado",
    "US-CT": "Connecticut",
    "US-DE": "Delaware",
    "US-DC": "District of Columbia",
    "US-FL": "Florida",
    "US-GA": "Georgia",
    "US-GU": "Guam",
    "US-HI": "Hawaii",
    "US-ID": "Idaho",
    "US-IL": "Illinois",
    "US-IN": "Indiana",
    "US-IA": "Iowa",
    "US-KS": "Kansas",
    "US-KY": "Kentucky",
    "US-LA": "Louisiana",
    "US-ME": "Maine",
    "US-MD": "Maryland",
    "US-MA": "Massachusetts",
    "US-MI": "Michigan",
    "US-MN": "Minnesota",
    "US-MS": "Mississippi",
    "US-MO": "Missouri",
    "US-MT": "Montana",
    "US-NE": "Nebraska",
    "US-NV": "Nevada",
    "US-NH": "New Hampshire",
    "US-NJ": "New Jersey",
    "US-NM": "New Mexico",
    "US-NY": "New York",
    "US-NC": "North Carolina",
    "US-ND": "North Dakota",
    "US-MP": "Northern Mariana Islands",
    "US-OH": "Ohio",
    "US-OK": "Oklahoma",
    "US-OR": "Oregon",
    "US-PA": "Pennsylvania",
    "US-PR": "Puerto Rico",
    "US-RI": "Rhode Island",
    "US-SC": "South Carolina",
    "US-SD": "South Dakota",
    "US-TN": "Tennessee",
    "US-TX": "Texas",
    "US-UT": "Utah",
    "US-VT": "Vermont",
    "US-VI": "Virgin Islands",
    "US-VA": "Virginia",
    "US-WA": "Washington",
    "US-WV": "West Virginia",
    "US-WI": "Wisconsin",
    "US-WY": "Wyoming"
  }
};

// ../core-sdk-js/src/localization/permissions/en.json
var en_default2 = {
  multiplayer: {
    name: "Online Multiplayer"
  },
  "leaderboard-and-rankings": {
    name: "Leaderboard and Rankings"
  },
  "join-groups": {
    name: "Join Groups"
  },
  "public-profile": {
    name: "Public Profile"
  },
  "custom-avatar": {
    name: "Custom Avatar"
  },
  "custom-username": {
    name: "Custom Username"
  },
  "text-chat-private": {
    name: "Text Chat (Private)"
  },
  "text-chat-public": {
    name: "Text Chat (Public)"
  },
  "voice-chat": {
    name: "Voice Chat"
  },
  "video-chat": {
    name: "Video Chat"
  },
  "online-status": {
    name: "Online Status"
  },
  "public-friend-list": {
    name: "Public Friend List"
  },
  "send-accept-friend-requests": {
    name: "Send Accept Friend Requests"
  },
  "link-to-third-party-chat": {
    name: "Link to Third Party Chat"
  },
  "virtual-events": {
    name: "Virtual Events"
  },
  "personalized-recommendations": {
    name: "Personalized Recommendations"
  },
  "targeted-ads": {
    name: "Targeted Ads"
  },
  profiling: {
    name: "Profiling"
  },
  "push-notifications": {
    name: "Push Notifications"
  },
  "share-to-social-media": {
    name: "Share to Social Media"
  },
  "direct-marketing": {
    name: "Direct Marketing"
  },
  forums: {
    name: "Forums"
  },
  "in-game-purchases": {
    name: "In-App Purchases"
  },
  "loot-boxes-paid-cosmetic-only": {
    name: "Loot Boxes Paid Cosmetic Only"
  },
  "loot-boxes-paid-gameplay-impacting": {
    name: "Loot Boxes Paid Usage Impacting"
  },
  "loot-boxes-kompu-gacha": {
    name: "Loot Boxes Kompu Gacha"
  },
  "loot-boxes-paid-open-loop": {
    name: "Loot Boxes Paid Open Loop"
  },
  "send-gifts": {
    name: "Send Gifts"
  },
  "simulated-gambling": {
    name: "Simulated Gambling"
  },
  "virtual-property-ownership": {
    name: "Virtual Property Ownership"
  },
  "camera-access": {
    name: "Camera Access"
  },
  "share-game-clips-screenshots": {
    name: "Share App Clips Screenshots"
  },
  "photo-video-sharing": {
    name: "Photo Video Sharing"
  },
  "real-time-location-sharing": {
    name: "Precise Location Sharing"
  },
  mods: {
    name: "User-Generated Content"
  },
  "gameplay-streaming": {
    name: "Streaming"
  },
  "gameplay-recording": {
    name: "Recording"
  },
  "link-to-third-party-streaming-app": {
    name: "Link to Third-Party Streaming App"
  },
  "ai-chat": {
    name: "AI Chat"
  },
  "ai-voice-mode": {
    name: "AI Voice Mode"
  },
  "ai-memory": {
    name: "AI Memory"
  },
  "ai-media-generation": {
    name: "AI Media Generation"
  },
  "ai-model-training": {
    name: "AI Model Training"
  },
  "ai-companion-chatbot": {
    name: "AI Companion Chatbot"
  },
  "ai-media-upload": {
    name: "AI Media Upload"
  },
  "ai-text-chat": {
    name: "AI Text Chat"
  },
  "ai-image-generation": {
    name: "AI Image Generation"
  },
  "ai-video-generation": {
    name: "AI Video Generation"
  },
  "ai-web-browsing": {
    name: "AI Web Browsing"
  },
  "ai-code-execution": {
    name: "AI Code Execution"
  },
  "ai-tool-use": {
    name: "AI Tool Use"
  },
  "ai-custom-models": {
    name: "AI Custom Models"
  },
  "ai-generated-avatars": {
    name: "AI Generated Avatars"
  },
  "augmented-reality": {
    name: "Augmented Reality"
  },
  "mature-language": {
    name: "Mature Language"
  },
  "motion-data": {
    name: "Motion Data"
  },
  "ai-chatbot": {
    name: "AI Chatbot"
  },
  pvp: {
    name: "PvP"
  },
  "chat-rooms-public": {
    name: "Chat Rooms (Public)"
  },
  "link-to-social-media-account": {
    name: "Link to Social Media Account"
  },
  auctions: {
    name: "Auctions"
  },
  "virtual-marketplace": {
    name: "Virtual Marketplace"
  },
  "contextual-ads": {
    name: "Contextual Ads"
  },
  "restricted-advertising-content": {
    name: "Restricted Advertising Content"
  },
  "disable-safety-prompts": {
    name: "Disable Safety Prompts"
  }
};

// ../core-sdk-js/src/localization/en.ts
var en = { ...en_default, permissions: en_default2 };

// ../core-sdk-js/src/strings.ts
var DEFAULT_STRINGS = en;
function mergeStrings(overrides) {
  if (!overrides) return DEFAULT_STRINGS;
  return {
    jurisdiction: { ...DEFAULT_STRINGS.jurisdiction, ...overrides.jurisdiction },
    age: { ...DEFAULT_STRINGS.age, ...overrides.age },
    askAnAdult: { ...DEFAULT_STRINGS.askAnAdult, ...overrides.askAnAdult },
    verifyAge: { ...DEFAULT_STRINGS.verifyAge, ...overrides.verifyAge },
    settings: { ...DEFAULT_STRINGS.settings, ...overrides.settings },
    subdivisions: { ...DEFAULT_STRINGS.subdivisions, ...overrides.subdivisions },
    permissions: mergePermissions(overrides.permissions)
  };
}
function mergePermissions(overrides) {
  const merged = { ...DEFAULT_STRINGS.permissions };
  for (const [name, copy] of Object.entries(overrides ?? {})) {
    merged[name] = { ...merged[name] ?? { name }, ...copy };
  }
  return merged;
}
var RTL_LANGUAGES = ["ar", "fa", "he", "ur"];
function textDirection(locale) {
  if (!locale) return void 0;
  const language = locale.split(/[-_]/)[0]?.toLowerCase() ?? "";
  return RTL_LANGUAGES.includes(language) ? "rtl" : "ltr";
}
function format(template, vars) {
  return template.replace(/\{(\w+)\}/g, (whole, key) => key in vars ? String(vars[key]) : whole);
}

// ../core-sdk-js/src/jurisdictions.ts
var COUNTRIES = [
  { code: "AD", name: "Andorra" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "AF", name: "Afghanistan" },
  { code: "AG", name: "Antigua and Barbuda" },
  { code: "AI", name: "Anguilla" },
  { code: "AL", name: "Albania" },
  { code: "AM", name: "Armenia" },
  { code: "AO", name: "Angola" },
  { code: "AQ", name: "Antarctica" },
  { code: "AR", name: "Argentina" },
  { code: "AS", name: "American Samoa" },
  { code: "AT", name: "Austria" },
  { code: "AU", name: "Australia" },
  { code: "AW", name: "Aruba" },
  { code: "AX", name: "Aland Islands" },
  { code: "AZ", name: "Azerbaijan" },
  { code: "BA", name: "Bosnia and Herzegovina" },
  { code: "BB", name: "Barbados" },
  { code: "BD", name: "Bangladesh" },
  { code: "BE", name: "Belgium" },
  { code: "BF", name: "Burkina Faso" },
  { code: "BG", name: "Bulgaria" },
  { code: "BH", name: "Bahrain" },
  { code: "BI", name: "Burundi" },
  { code: "BJ", name: "Benin" },
  { code: "BL", name: "Saint Barthelemy" },
  { code: "BM", name: "Bermuda" },
  { code: "BN", name: "Brunei Darussalam" },
  { code: "BO", name: "Bolivia" },
  { code: "BQ", name: "Bonaire, Sint Eustatius and Saba" },
  { code: "BR", name: "Brazil" },
  { code: "BS", name: "Bahamas" },
  { code: "BT", name: "Bhutan" },
  { code: "BV", name: "Bouvet Island" },
  { code: "BW", name: "Botswana" },
  { code: "BY", name: "Belarus" },
  { code: "BZ", name: "Belize" },
  { code: "CA", name: "Canada" },
  { code: "CC", name: "Cocos (Keeling) Islands" },
  { code: "CD", name: "Congo (Democratic Republic)" },
  { code: "CF", name: "Central African Republic" },
  { code: "CG", name: "Congo" },
  { code: "CH", name: "Switzerland" },
  { code: "CI", name: "Cote d'Ivoire" },
  { code: "CK", name: "Cook Islands" },
  { code: "CL", name: "Chile" },
  { code: "CM", name: "Cameroon" },
  { code: "CN", name: "China" },
  { code: "CO", name: "Colombia" },
  { code: "CR", name: "Costa Rica" },
  { code: "CU", name: "Cuba" },
  { code: "CV", name: "Cabo Verde" },
  { code: "CW", name: "Curacao" },
  { code: "CX", name: "Christmas Island" },
  { code: "CY", name: "Cyprus" },
  { code: "CZ", name: "Czechia" },
  { code: "DE", name: "Germany" },
  { code: "DJ", name: "Djibouti" },
  { code: "DK", name: "Denmark" },
  { code: "DM", name: "Dominica" },
  { code: "DO", name: "Dominican Republic" },
  { code: "DZ", name: "Algeria" },
  { code: "EC", name: "Ecuador" },
  { code: "EE", name: "Estonia" },
  { code: "EG", name: "Egypt" },
  { code: "EH", name: "Western Sahara" },
  { code: "ER", name: "Eritrea" },
  { code: "ES", name: "Spain" },
  { code: "ET", name: "Ethiopia" },
  { code: "FI", name: "Finland" },
  { code: "FJ", name: "Fiji" },
  { code: "FK", name: "Falkland Islands" },
  { code: "FM", name: "Micronesia" },
  { code: "FO", name: "Faroe Islands" },
  { code: "FR", name: "France" },
  { code: "GA", name: "Gabon" },
  { code: "GB", name: "United Kingdom" },
  { code: "GD", name: "Grenada" },
  { code: "GE", name: "Georgia" },
  { code: "GF", name: "French Guiana" },
  { code: "GG", name: "Guernsey" },
  { code: "GH", name: "Ghana" },
  { code: "GI", name: "Gibraltar" },
  { code: "GL", name: "Greenland" },
  { code: "GM", name: "Gambia" },
  { code: "GN", name: "Guinea" },
  { code: "GP", name: "Guadeloupe" },
  { code: "GQ", name: "Equatorial Guinea" },
  { code: "GR", name: "Greece" },
  { code: "GS", name: "South Georgia and the South Sandwich Islands" },
  { code: "GT", name: "Guatemala" },
  { code: "GU", name: "Guam" },
  { code: "GW", name: "Guinea-Bissau" },
  { code: "GY", name: "Guyana" },
  { code: "HK", name: "Hong Kong" },
  { code: "HM", name: "Heard Island and McDonald Islands" },
  { code: "HN", name: "Honduras" },
  { code: "HR", name: "Croatia" },
  { code: "HT", name: "Haiti" },
  { code: "HU", name: "Hungary" },
  { code: "ID", name: "Indonesia" },
  { code: "IE", name: "Ireland" },
  { code: "IL", name: "Israel" },
  { code: "IM", name: "Isle of Man" },
  { code: "IN", name: "India" },
  { code: "IO", name: "British Indian Ocean Territory" },
  { code: "IQ", name: "Iraq" },
  { code: "IR", name: "Iran" },
  { code: "IS", name: "Iceland" },
  { code: "IT", name: "Italy" },
  { code: "JE", name: "Jersey" },
  { code: "JM", name: "Jamaica" },
  { code: "JO", name: "Jordan" },
  { code: "JP", name: "Japan" },
  { code: "KE", name: "Kenya" },
  { code: "KG", name: "Kyrgyzstan" },
  { code: "KH", name: "Cambodia" },
  { code: "KI", name: "Kiribati" },
  { code: "KM", name: "Comoros" },
  { code: "KN", name: "Saint Kitts and Nevis" },
  { code: "KP", name: "Korea (Democratic People's Republic)" },
  { code: "KR", name: "Korea (Republic of)" },
  { code: "KW", name: "Kuwait" },
  { code: "KY", name: "Cayman Islands" },
  { code: "KZ", name: "Kazakhstan" },
  { code: "LA", name: "Lao People's Democratic Republic" },
  { code: "LB", name: "Lebanon" },
  { code: "LC", name: "Saint Lucia" },
  { code: "LI", name: "Liechtenstein" },
  { code: "LK", name: "Sri Lanka" },
  { code: "LR", name: "Liberia" },
  { code: "LS", name: "Lesotho" },
  { code: "LT", name: "Lithuania" },
  { code: "LU", name: "Luxembourg" },
  { code: "LV", name: "Latvia" },
  { code: "LY", name: "Libya" },
  { code: "MA", name: "Morocco" },
  { code: "MC", name: "Monaco" },
  { code: "MD", name: "Moldova" },
  { code: "ME", name: "Montenegro" },
  { code: "MF", name: "Saint Martin (French part)" },
  { code: "MG", name: "Madagascar" },
  { code: "MH", name: "Marshall Islands" },
  { code: "MK", name: "North Macedonia" },
  { code: "ML", name: "Mali" },
  { code: "MM", name: "Myanmar" },
  { code: "MN", name: "Mongolia" },
  { code: "MO", name: "Macao" },
  { code: "MP", name: "Northern Mariana Islands" },
  { code: "MQ", name: "Martinique" },
  { code: "MR", name: "Mauritania" },
  { code: "MS", name: "Montserrat" },
  { code: "MT", name: "Malta" },
  { code: "MU", name: "Mauritius" },
  { code: "MV", name: "Maldives" },
  { code: "MW", name: "Malawi" },
  { code: "MX", name: "Mexico" },
  { code: "MY", name: "Malaysia" },
  { code: "MZ", name: "Mozambique" },
  { code: "NA", name: "Namibia" },
  { code: "NC", name: "New Caledonia" },
  { code: "NE", name: "Niger" },
  { code: "NF", name: "Norfolk Island" },
  { code: "NG", name: "Nigeria" },
  { code: "NI", name: "Nicaragua" },
  { code: "NL", name: "Netherlands" },
  { code: "NO", name: "Norway" },
  { code: "NP", name: "Nepal" },
  { code: "NR", name: "Nauru" },
  { code: "NU", name: "Niue" },
  { code: "NZ", name: "New Zealand" },
  { code: "OM", name: "Oman" },
  { code: "PA", name: "Panama" },
  { code: "PE", name: "Peru" },
  { code: "PF", name: "French Polynesia" },
  { code: "PG", name: "Papua New Guinea" },
  { code: "PH", name: "Philippines" },
  { code: "PK", name: "Pakistan" },
  { code: "PL", name: "Poland" },
  { code: "PM", name: "Saint Pierre and Miquelon" },
  { code: "PN", name: "Pitcairn" },
  { code: "PR", name: "Puerto Rico" },
  { code: "PS", name: "Palestine" },
  { code: "PT", name: "Portugal" },
  { code: "PW", name: "Palau" },
  { code: "PY", name: "Paraguay" },
  { code: "QA", name: "Qatar" },
  { code: "RE", name: "Reunion" },
  { code: "RO", name: "Romania" },
  { code: "RS", name: "Serbia" },
  { code: "RU", name: "Russian Federation" },
  { code: "RW", name: "Rwanda" },
  { code: "SA", name: "Saudi Arabia" },
  { code: "SB", name: "Solomon Islands" },
  { code: "SC", name: "Seychelles" },
  { code: "SD", name: "Sudan" },
  { code: "SE", name: "Sweden" },
  { code: "SG", name: "Singapore" },
  { code: "SH", name: "Saint Helena, Ascension and Tristan da Cunha" },
  { code: "SI", name: "Slovenia" },
  { code: "SJ", name: "Svalbard and Jan Mayen" },
  { code: "SK", name: "Slovakia" },
  { code: "SL", name: "Sierra Leone" },
  { code: "SM", name: "San Marino" },
  { code: "SN", name: "Senegal" },
  { code: "SO", name: "Somalia" },
  { code: "SR", name: "Suriname" },
  { code: "SS", name: "South Sudan" },
  { code: "ST", name: "Sao Tome and Principe" },
  { code: "SV", name: "El Salvador" },
  { code: "SX", name: "Sint Maarten (Dutch part)" },
  { code: "SY", name: "Syrian Arab Republic" },
  { code: "SZ", name: "Eswatini" },
  { code: "TC", name: "Turks and Caicos Islands" },
  { code: "TD", name: "Chad" },
  { code: "TF", name: "French Southern Territories" },
  { code: "TG", name: "Togo" },
  { code: "TH", name: "Thailand" },
  { code: "TJ", name: "Tajikistan" },
  { code: "TK", name: "Tokelau" },
  { code: "TL", name: "Timor-Leste" },
  { code: "TM", name: "Turkmenistan" },
  { code: "TN", name: "Tunisia" },
  { code: "TO", name: "Tonga" },
  { code: "TR", name: "Turkiye" },
  { code: "TT", name: "Trinidad and Tobago" },
  { code: "TV", name: "Tuvalu" },
  { code: "TW", name: "Taiwan" },
  { code: "TZ", name: "Tanzania" },
  { code: "UA", name: "Ukraine" },
  { code: "UG", name: "Uganda" },
  { code: "UM", name: "United States Minor Outlying Islands" },
  { code: "US", name: "United States" },
  { code: "UY", name: "Uruguay" },
  { code: "UZ", name: "Uzbekistan" },
  { code: "VA", name: "Holy See" },
  { code: "VC", name: "Saint Vincent and the Grenadines" },
  { code: "VE", name: "Venezuela" },
  { code: "VG", name: "Virgin Islands (British)" },
  { code: "VI", name: "Virgin Islands (U.S.)" },
  { code: "VN", name: "Viet Nam" },
  { code: "VU", name: "Vanuatu" },
  { code: "WF", name: "Wallis and Futuna" },
  { code: "WS", name: "Samoa" },
  { code: "YE", name: "Yemen" },
  { code: "YT", name: "Mayotte" },
  { code: "ZA", name: "South Africa" },
  { code: "ZM", name: "Zambia" },
  { code: "ZW", name: "Zimbabwe" }
];
var SUBDIVISION_CODES = Object.keys(DEFAULT_STRINGS.subdivisions);
var ENGLISH_COUNTRY_NAMES = new Map(COUNTRIES.map((c) => [c.code, c.name]));
function validLocale(locale) {
  if (!locale) return void 0;
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return void 0;
  }
}
function countryNamer(locale) {
  const english = (code) => ENGLISH_COUNTRY_NAMES.get(code) ?? code;
  if (!locale || locale.split("-")[0] === "en" || typeof Intl.DisplayNames !== "function") return english;
  const names = new Intl.DisplayNames([locale], { type: "region", fallback: "none" });
  return (code) => names.of(code) ?? english(code);
}
function localizeJurisdictions(strings, locale) {
  const tag = validLocale(locale);
  const country = countryNamer(tag);
  const options = [
    ...COUNTRIES.map((c) => ({ code: c.code, name: country(c.code) })),
    ...SUBDIVISION_CODES.map((code) => ({
      code,
      name: format(strings.jurisdiction.subdivisionName, {
        country: country(code.slice(0, 2)),
        subdivision: strings.subdivisions[code] ?? DEFAULT_STRINGS.subdivisions[code] ?? code
      })
    }))
  ];
  const collator = new Intl.Collator(tag);
  return options.sort((a, b) => collator.compare(a.name, b.name));
}
var JURISDICTIONS = localizeJurisdictions(DEFAULT_STRINGS);

// ../core-sdk-js/src/core/challengeStream.ts
var MAX_FAILED_OPENS = 2;
var RECONNECT_BASE_MS = 1e3;
var RECONNECT_MAX_MS = 3e4;
var MIN_HEALTHY_STREAM_MS = 1e3;
function createChallengeWatch(options) {
  const now = options.now ?? (() => Date.now());
  const base = options.reconnectBaseMs ?? RECONNECT_BASE_MS;
  let challengeId = null;
  let fellBack = false;
  let watch = null;
  let timer = null;
  let failedOpens = 0;
  let backoff = base;
  let handled = Promise.resolve();
  function stop() {
    watch?.abort();
    watch = null;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }
  function retry(current, delay) {
    timer = setTimeout(() => {
      timer = null;
      if (watch === current) open(current);
    }, delay);
  }
  function retryWithBackoff(current) {
    retry(current, backoff);
    backoff = Math.min(backoff * 2, RECONNECT_MAX_MS);
  }
  function open(current) {
    const id = challengeId;
    if (!id) return;
    const openedAt = now();
    let snapshot = false;
    options.client.challengeStream(
      id,
      (status) => {
        snapshot = true;
        handled = handled.then(async () => {
          if (watch !== current) return;
          let keepWatching = true;
          try {
            keepWatching = await options.onStatus(status);
          } catch (e) {
            console.error("[k-ID] could not handle a challenge status; will retry", e);
          }
          if (!keepWatching && watch === current) stop();
        });
      },
      current.signal
    ).then(async (end) => {
      await handled;
      if (watch !== current) return;
      if (!snapshot) return failOpen(current);
      failedOpens = 0;
      if (end.closed && now() - openedAt >= MIN_HEALTHY_STREAM_MS) {
        backoff = base;
        retry(current, end.retryMs ?? 0);
        return;
      }
      retryWithBackoff(current);
    }).catch((e) => {
      if (watch !== current) return;
      failOpen(current, e.code === "not_found");
    });
  }
  function failOpen(current, unavailable = false) {
    failedOpens += 1;
    if (unavailable || failedOpens >= MAX_FAILED_OPENS) {
      stop();
      fellBack = true;
      options.onFallback();
      return;
    }
    retryWithBackoff(current);
  }
  return {
    start(id) {
      if (id !== challengeId) {
        stop();
        challengeId = id;
        fellBack = false;
        failedOpens = 0;
        backoff = base;
      }
      if (fellBack) return false;
      if (watch) return true;
      watch = new AbortController();
      open(watch);
      return true;
    },
    stop,
    get active() {
      return watch !== null;
    }
  };
}

// ../core-sdk-js/src/core/parentCode.ts
import { encode } from "uqr";
function parentCodeOf(challenge) {
  const { oneTimePassword: code, url } = challenge;
  if (!code || !url) return null;
  let website;
  try {
    website = new URL(url).host;
  } catch {
    return null;
  }
  return { code, url, website, expiresAt: challenge.otpExpiresAt ?? null };
}
function qrModules(url) {
  return encode(url, { ecc: "M", border: 0 }).data;
}

// ../core-sdk-js/src/core/sessionStore.ts
function createSessionOrder() {
  const sent = /* @__PURE__ */ new Map();
  const committed = /* @__PURE__ */ new Map();
  return {
    take(sessionId) {
      const ticket = (sent.get(sessionId) ?? 0) + 1;
      sent.set(sessionId, ticket);
      return ticket;
    },
    admit(sessionId, ticket) {
      if (ticket <= (committed.get(sessionId) ?? 0)) return false;
      committed.set(sessionId, ticket);
      return true;
    }
  };
}
function createSessionStore() {
  const latest = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  return {
    publish(session) {
      if (latest.get(session.sessionId) === session) return;
      latest.set(session.sessionId, session);
      for (const l of listeners) l(session);
    },
    current: (sessionId) => latest.get(sessionId) ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    order: createSessionOrder()
  };
}

// ../core-sdk-js/src/core/verifyAge.ts
var MIN_POLL_INTERVAL_MS = 3e4;
var MAX_POLL_BACKOFF_MS = 3e5;
function createVerifyAgeController(options) {
  const { client, sessionId, onSession } = options;
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h));
  const interval = Math.max(MIN_POLL_INTERVAL_MS, options.pollIntervalMs ?? MIN_POLL_INTERVAL_MS);
  let started = false;
  let checked = false;
  let polling = false;
  let confirming = false;
  let confirmation = 0;
  let collectedEmail;
  let backoff = interval;
  let timer = null;
  let fallbackDelay = 0;
  const stream = createChallengeWatch({
    client,
    now,
    onStatus: async (status) => {
      const pending = await handleStatus(status);
      if (pending) schedule(Infinity);
      return pending;
    },
    onFallback: () => schedule(fallbackDelay)
  });
  let state = {
    status: "running",
    step: "checking",
    challengeId: null,
    rawChallengeStatus: null,
    expiresAt: null,
    error: null
  };
  const listeners = /* @__PURE__ */ new Set();
  function commit(patch) {
    state = { ...state, ...patch };
    for (const l of listeners) l();
  }
  function stopTimer() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }
  function schedule(delay) {
    if (!started) return;
    stopTimer();
    if (state.expiresAt) {
      const remaining = Date.parse(state.expiresAt) - now();
      if (remaining <= 0) {
        finish("fail");
        return;
      }
      delay = Math.min(delay, remaining);
    }
    if (Number.isFinite(delay)) timer = setTimer(poll, delay);
  }
  function watch(delay) {
    if (!started || !state.challengeId) return;
    fallbackDelay = delay;
    schedule(stream.start(state.challengeId) ? Infinity : delay);
  }
  function finish(status, detail) {
    if (status === "error") console.error("[k-ID] age verification error", detail);
    stopTimer();
    stream.stop();
    commit({
      status,
      step: null,
      rawChallengeStatus: status === "fail" ? "fail" : state.rawChallengeStatus,
      error: status === "error" ? toKidError(detail) : null
    });
  }
  function scheduleConfirm(delay) {
    if (!started) return;
    stopTimer();
    timer = setTimer(() => {
      timer = null;
      void confirmPass();
    }, delay);
  }
  async function confirmPass() {
    const id = ++confirmation;
    confirming = true;
    let verifiedAge;
    let civilAge;
    try {
      const ticket = options.order?.take(sessionId);
      const read = await client.sessionGet(sessionId);
      if (id !== confirmation) return;
      if (read.session) {
        if (ticket === void 0 || options.order?.admit(sessionId, ticket)) onSession?.(read.session);
        else options.onDropped?.();
      }
      verifiedAge = read.session?.ageVerification?.verifiedAge;
      civilAge = await options.civilAge();
      if (id !== confirmation) return;
    } catch (e) {
      if (id !== confirmation) return;
      console.error("[k-ID] could not re-read the session after verifying age; will retry", e);
      backoff = Math.min(backoff * 2, MAX_POLL_BACKOFF_MS);
      commit({ status: "error", step: null, error: toKidError(e) });
      scheduleConfirm(backoff);
      return;
    }
    confirming = false;
    backoff = interval;
    if (verifiedAge !== void 0 && civilAge !== void 0 && verifiedAge >= civilAge) {
      commit({ status: "pass", step: null, error: null, rawChallengeStatus: state.challengeId ? "pass" : null });
      return;
    }
    finish("fail");
  }
  async function check() {
    checked = true;
    try {
      const res = await client.sessionVerifyAge(sessionId);
      if (res.status === "PASS") {
        await confirmPass();
        return;
      }
      if (res.status === "FAIL") {
        finish("fail");
        return;
      }
      if (!res.challenge) {
        finish("error", "challenge without an id");
        return;
      }
      commit({ step: "email", challengeId: res.challenge.challengeId, rawChallengeStatus: "pending" });
    } catch (e) {
      finish("error", e);
    }
  }
  async function poll() {
    timer = null;
    polling = true;
    try {
      await pollOnce();
    } finally {
      polling = false;
    }
  }
  async function pollOnce() {
    const challengeId = state.challengeId;
    if (!challengeId) return;
    try {
      const status = await client.challengeGetStatus(challengeId);
      backoff = interval;
      if (await handleStatus(status)) schedule(stream.active ? Infinity : interval);
    } catch (e) {
      console.error("[k-ID] age verification poll failed; will retry", e);
      backoff = Math.min(backoff * 2, MAX_POLL_BACKOFF_MS);
      schedule(stream.active ? Infinity : backoff);
    }
  }
  async function handleStatus(status) {
    if (status.status === "PASS") {
      stopTimer();
      stream.stop();
      await confirmPass();
      return false;
    }
    if (status.status === "FAIL" || status.expiresAt && now() > Date.parse(status.expiresAt)) {
      finish("fail");
      return false;
    }
    commit({
      rawChallengeStatus: status.status === "IN_PROGRESS" ? "in-progress" : "pending",
      expiresAt: status.expiresAt ?? null
    });
    return true;
  }
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (state.status === "fail" || state.status === "error" && !confirming) {
        stopTimer();
        started = true;
        backoff = interval;
        commit({
          status: "running",
          step: "checking",
          challengeId: null,
          rawChallengeStatus: null,
          expiresAt: null,
          error: null
        });
        void check();
        return;
      }
      if (started) return;
      started = true;
      if (!checked) {
        void check();
        return;
      }
      if (polling || timer !== null || stream.active) return;
      if (confirming) scheduleConfirm(0);
      else if (state.status === "pending") watch(0);
    },
    setEmail(email) {
      collectedEmail = email;
    },
    async submit() {
      const challengeId = state.challengeId;
      if (!challengeId || state.status !== "running" && state.status !== "pending") {
        console.warn("[k-ID] submit() called before a challenge exists; nothing to send.");
        return { ok: false, error: localKidError("invalid_request") };
      }
      const email = collectedEmail;
      if (!email) {
        console.warn(
          "[k-ID] submit() called without an email; pass one to `verifyAge.submit` or render <KidSessionVerifyAge>."
        );
        return { ok: false, error: localKidError("invalid_request") };
      }
      const res = await client.challengeSendEmail(challengeId, email);
      if (!res.ok) {
        console.error("[k-ID] could not send the verification email", res.error);
        return { ok: false, error: res.error };
      }
      backoff = interval;
      commit({ status: "pending", step: null });
      watch(interval);
      return { ok: true };
    },
    destroy() {
      stopTimer();
      stream.stop();
      started = false;
    }
  };
}

// ../core-sdk-js/src/core/ageGate.ts
var MIN_POLL_INTERVAL_MS2 = 3e4;
var MAX_POLL_BACKOFF_MS2 = 3e5;
var MAX_CHECK_ATTEMPTS = 3;
var CHECK_RETRY_MS = 1e3;
function resumableChallengeId(state) {
  return state.status === "pending" ? state.challengeId : null;
}
var CONSENT_TYPE_MARKER = "PARENTAL_CONSENT";
var ASSURANCE_TYPE_MARKER = "AGE_GATE_AGE_ASSURANCE";
function isConsentChallenge(type) {
  return !type || type.includes(CONSENT_TYPE_MARKER);
}
function isAssuranceChallenge(type) {
  return !!type && type.includes(ASSURANCE_TYPE_MARKER);
}
function challengeKindOf(type) {
  if (isConsentChallenge(type)) return "parentalConsent";
  if (isAssuranceChallenge(type)) return "ageAssurance";
  return null;
}
function platformAgeGates(requirements) {
  function gates(ages) {
    const sorted = [...new Set(ages.filter((a) => a !== void 0 && a > 0))].sort((a, b) => a - b);
    return sorted.every((gate, i) => gate - (sorted[i - 1] ?? 0) >= 2) ? sorted : null;
  }
  return gates([requirements.minimumAge, requirements.accessAge, requirements.civilAge]) ?? gates([requirements.accessAge, requirements.civilAge]) ?? [];
}
function sameAge(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
function createAgeGateController(options) {
  const { client } = options;
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h));
  const interval = Math.max(MIN_POLL_INTERVAL_MS2, options.pollIntervalMs ?? MIN_POLL_INTERVAL_MS2);
  const initial = options.initial ?? {};
  const resuming = Boolean(initial.challengeId || initial.sessionId);
  const prop = { jurisdiction: initial.jurisdiction, age: initial.age, email: initial.email };
  const collected = {};
  let locked = resuming;
  let lockedJurisdiction = initial.jurisdiction;
  let lockedAge = initial.age;
  let checked = resuming;
  let checking = false;
  let started = false;
  let resumeStarted = false;
  let polling = false;
  let requirementsFetched = false;
  let autoResolveFailed = false;
  let checkAttempts = 0;
  let warnedLock = false;
  let etag = null;
  const order = options.sessions?.order ?? createSessionOrder();
  let refreshing = null;
  let repairing = false;
  let repairAgain = false;
  let backoff = interval;
  let timer = null;
  const platformAgeSignal = options.platformAgeSignal ?? client.platformAgeSignal;
  let platformAsked = false;
  let askingPlatform = false;
  let platformSignal = null;
  let unsubscribeSessions = null;
  let fallbackDelay = 0;
  const stream = createChallengeWatch({
    client,
    now,
    onStatus: async (status) => {
      const pending = await handleStatus(status);
      if (pending) scheduleWithinDeadline(Infinity);
      return pending;
    },
    onFallback: () => scheduleWithinDeadline(fallbackDelay)
  });
  let state = {
    status: initial.challengeId ? "pending" : "running",
    step: null,
    challengeId: initial.challengeId ?? null,
    challengeKind: null,
    sessionId: initial.sessionId ?? null,
    session: null,
    claimToken: null,
    rawChallengeStatus: initial.challengeId ? "pending" : null,
    expiresAt: null,
    parentCode: null,
    requirements: null,
    emailProvided: initial.email !== void 0,
    error: null
  };
  state = { ...state, step: computeStep(state) };
  const listeners = /* @__PURE__ */ new Set();
  function emit() {
    for (const l of listeners) l();
  }
  let verifyAge = null;
  function syncVerifyAge() {
    const sessionId = state.status === "pass" ? state.sessionId : null;
    if (!sessionId || verifyAge?.sessionId === sessionId) return;
    verifyAge?.controller.destroy();
    verifyAge = {
      sessionId,
      controller: createVerifyAgeController({
        client,
        sessionId,
        civilAge: sessionCivilAge,
        onSession: (session) => {
          etag = null;
          commit({ session });
        },
        order,
        // A dropped confirming read is repaired here, so the session it may have missed still reaches the gate.
        onDropped: () => repair(sessionId),
        pollIntervalMs: options.pollIntervalMs,
        now: options.now,
        setTimer: options.setTimer,
        clearTimer: options.clearTimer
      })
    };
  }
  async function sessionCivilAge() {
    if (state.requirements) return state.requirements.civilAge;
    const jurisdiction = state.session?.jurisdiction;
    if (!jurisdiction) return void 0;
    const requirements = await client.getRequirements(jurisdiction);
    commit({ requirements });
    return requirements.civilAge;
  }
  function fetchSessionRequirements(session) {
    if (state.requirements !== null || !session?.jurisdiction) return;
    void client.getRequirements(session.jurisdiction).then((requirements) => commit({ requirements })).catch((e) => console.error("[k-ID] could not load the requirements", e));
  }
  function effectiveJurisdiction() {
    return locked ? lockedJurisdiction : collected.jurisdiction ?? prop.jurisdiction;
  }
  function effectiveAge() {
    return locked ? lockedAge : prop.age ?? collected.age;
  }
  function effectiveEmail() {
    return prop.email ?? collected.email;
  }
  function jurisdictionArg() {
    const j = effectiveJurisdiction();
    return j && j.toLowerCase() !== "auto" ? j : void 0;
  }
  function needJurisdiction() {
    if (jurisdictionArg() !== void 0) return false;
    return effectiveJurisdiction() === void 0 || autoResolveFailed;
  }
  function computeStep({ status, challengeId, challengeKind }) {
    if (status !== "running") return null;
    if (needJurisdiction()) return "jurisdiction";
    if (challengeId) return challengeKind === "ageAssurance" ? "ageAssurance" : "parentalConsent";
    if (!checked && effectiveAge() === void 0 && platformSignal === null) {
      return platformAgeSignal && !platformAsked ? "checking" : "age";
    }
    return "checking";
  }
  function isCannotResolve(e) {
    return typeof e === "object" && e !== null && e.rawCode === "CANNOT_RESOLVE_JURISDICTION";
  }
  function commit(patch) {
    const prev = state.session;
    const next = { ...state, ...patch };
    if (next.status !== "running" && next.status !== "pending") next.parentCode = null;
    state = { ...next, step: computeStep(next) };
    syncVerifyAge();
    emit();
    if (state.session && state.session !== prev) options.sessions?.publish(state.session);
  }
  function adoptSession(session) {
    if (session === state.session || session.sessionId !== state.sessionId) return;
    etag = null;
    commit({ session });
  }
  function catchUpSession() {
    const cached = state.session && state.sessionId ? options.sessions?.current(state.sessionId) : null;
    if (cached) adoptSession(cached);
  }
  function stopTimer() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  }
  function schedule(delay) {
    if (!started) return;
    stopTimer();
    if (Number.isFinite(delay)) timer = setTimer(poll, delay);
  }
  function watch(delay) {
    if (!started || !state.challengeId) return;
    fallbackDelay = delay;
    scheduleWithinDeadline(stream.start(state.challengeId) ? Infinity : delay);
  }
  function rearm() {
    if (polling || timer !== null || stream.active || !state.challengeId || !watching()) return;
    backoff = interval;
    watch(0);
  }
  function watching() {
    return state.status === "pending" || state.status === "running" && state.parentCode !== null;
  }
  function scheduleWithinDeadline(delay) {
    if (state.expiresAt) {
      const remaining = Date.parse(state.expiresAt) - now();
      if (remaining <= 0) {
        commit({ rawChallengeStatus: "fail" });
        fail("fail", "challenge expired");
        return;
      }
      delay = Math.min(delay, remaining);
    }
    schedule(delay);
  }
  function maybeFetchRequirements() {
    if (!started || requirementsFetched) return;
    if (jurisdictionArg() === void 0 && (effectiveJurisdiction() === void 0 || autoResolveFailed)) return;
    requirementsFetched = true;
    void client.getRequirements(jurisdictionArg()).then((requirements) => {
      commit({ requirements });
      maybeAskPlatform(requirements);
      maybeCheck();
    }).catch((e) => {
      if (jurisdictionArg() === void 0 && isCannotResolve(e)) {
        autoResolveFailed = true;
        requirementsFetched = false;
        commit({});
        return;
      }
      fail("error", e);
    });
  }
  function maybeAskPlatform(requirements) {
    const ask = platformAgeSignal;
    if (!ask || platformAsked) return;
    platformAsked = true;
    const gates = platformAgeGates(requirements);
    if (effectiveAge() !== void 0 || !requirements.approvedAgeCollectionMethods.includes("platform-account") || gates.length === 0) {
      commit({});
      return;
    }
    askingPlatform = true;
    void (async () => {
      if (await client.platformAgeSignalTrusted()) platformSignal = await ask(gates).catch(() => null);
      askingPlatform = false;
      commit({});
      maybeCheck();
    })();
  }
  function maybeCheck() {
    if (!started || checked || checking || resuming || askingPlatform) return;
    if (effectiveAge() === void 0 && platformSignal === null) return;
    if (state.requirements === null) return;
    void runCheck();
  }
  async function runCheck() {
    lockedJurisdiction = effectiveJurisdiction();
    lockedAge = effectiveAge();
    checking = true;
    locked = true;
    commit({ status: "running" });
    try {
      const res = await client.ageGateCheck(lockedAge, jurisdictionArg(), platformSignal ?? void 0);
      checked = true;
      checking = false;
      if (res.status === "PROHIBITED") {
        commit({ status: "prohibited", session: null, challengeId: null });
        return;
      }
      if (res.status === "PASS") {
        const minted = res.session ? admitRead(res.session.sessionId, order.take(res.session.sessionId), { session: res.session, etag: null }) : null;
        commit({
          status: "pass",
          session: minted,
          sessionId: res.session?.sessionId ?? null,
          challengeId: null,
          claimToken: res.claimToken ?? null
        });
        return;
      }
      const kind = res.challenge ? challengeKindOf(res.challenge.type) : null;
      if (res.challenge && kind) {
        commit({
          status: "running",
          challengeId: res.challenge.challengeId,
          challengeKind: kind,
          rawChallengeStatus: "pending",
          claimToken: res.claimToken ?? null,
          parentCode: kind === "parentalConsent" ? parentCodeOf(res.challenge) : null
        });
        if (state.parentCode) watch(interval);
        return;
      }
      fail(
        "error",
        res.challenge?.type ? `unsupported challenge type ${res.challenge.type}` : "challenge without an id"
      );
    } catch (e) {
      checking = false;
      const status = e.status;
      const transient = typeof status !== "number" || status >= 500;
      checkAttempts += 1;
      if (transient && checkAttempts < MAX_CHECK_ATTEMPTS) {
        if (!started) return;
        stopTimer();
        timer = setTimer(() => void runCheck(), CHECK_RETRY_MS);
        return;
      }
      checked = true;
      fail("error", e);
    }
  }
  function fail(status, detail) {
    if (status === "error") console.error("[k-ID] age gate error", detail);
    stopTimer();
    stream.stop();
    commit({ status, error: status === "error" ? toKidError(detail) : null });
  }
  async function submit() {
    const challengeId = state.challengeId;
    if (!challengeId) {
      console.warn("[k-ID] submit() called before a challenge exists; nothing to send.");
      return { ok: false, error: localKidError("invalid_request") };
    }
    const email = effectiveEmail();
    if (!email) {
      console.warn(
        "[k-ID] submit() called without an email; provide the `email` prop or render <KidAskAnAdult> / <KidVerifyAge>."
      );
      return { ok: false, error: localKidError("invalid_request") };
    }
    const res = await client.challengeSendEmail(challengeId, email).catch((e) => ({ ok: false, error: toKidError(e) }));
    if (res.ok) {
      const live = state.challengeId === challengeId && (state.status === "running" || state.status === "pending");
      if (!live) return { ok: true };
      backoff = interval;
      commit({ status: "pending", rawChallengeStatus: "pending" });
      watch(interval);
      return { ok: true };
    }
    console.error("[k-ID] could not send the challenge email", res.error);
    return { ok: false, error: res.error };
  }
  function refreshParentCode() {
    const challengeId = state.challengeId;
    if (!challengeId || !state.parentCode)
      return Promise.resolve({ ok: false, error: localKidError("invalid_request") });
    if (refreshing?.challengeId === challengeId) return refreshing.result;
    const result = requestParentCode(challengeId).finally(() => {
      if (refreshing?.result === result) refreshing = null;
    });
    refreshing = { challengeId, result };
    return result;
  }
  async function requestParentCode(challengeId) {
    const res = await client.challengeGenerateOtp(challengeId).catch((e) => ({ ok: false, error: toKidError(e) }));
    if (!res.ok) {
      console.error("[k-ID] could not get a new parent code", res.error);
      return res;
    }
    const parentCode = parentCodeOf(res.otp);
    if (parentCode && state.challengeId === challengeId && (state.status === "running" || state.status === "pending")) {
      commit({ parentCode });
    }
    return { ok: true };
  }
  async function poll() {
    timer = null;
    polling = true;
    try {
      await pollOnce();
    } finally {
      polling = false;
    }
  }
  async function pollOnce() {
    const challengeId = state.challengeId;
    if (!challengeId) return;
    try {
      const status = await client.challengeGetStatus(challengeId);
      const live = state.challengeId === challengeId && (state.status === "running" || state.status === "pending");
      if (!live) return;
      backoff = interval;
      if (await handleStatus(status)) scheduleWithinDeadline(stream.active ? Infinity : interval);
    } catch (e) {
      console.error("[k-ID] poll failed; will retry", e);
      backoff = Math.min(backoff * 2, MAX_POLL_BACKOFF_MS2);
      scheduleWithinDeadline(stream.active ? Infinity : backoff);
    }
  }
  async function handleStatus(status) {
    if (!state.challengeKind && status.type) {
      const kind = challengeKindOf(status.type);
      if (kind) commit({ challengeKind: kind });
    }
    if (status.status === "PASS") {
      const sessionId = status.sessionId ?? state.sessionId ?? null;
      let session = state.session;
      if (sessionId) {
        const ticket = order.take(sessionId);
        const read = await client.sessionGet(sessionId);
        session = admitRead(sessionId, ticket, read) ?? session;
      }
      stopTimer();
      stream.stop();
      commit({ status: "pass", rawChallengeStatus: "pass", session, sessionId });
      fetchSessionRequirements(session);
      return false;
    }
    if (status.status === "FAIL") {
      commit({ rawChallengeStatus: "fail" });
      fail("fail", "challenge failed");
      return false;
    }
    if (status.expiresAt && now() > Date.parse(status.expiresAt)) {
      commit({ rawChallengeStatus: "fail" });
      fail("fail", "challenge expired");
      return false;
    }
    const raw = status.status === "IN_PROGRESS" ? "in-progress" : "pending";
    commit({ rawChallengeStatus: raw, expiresAt: status.expiresAt ?? null });
    return true;
  }
  function admitRead(sessionId, ticket, read) {
    if (!read.session) return null;
    if (order.admit(sessionId, ticket)) {
      etag = read.etag;
      return read.session;
    }
    queueMicrotask(() => repair(sessionId));
    return options.sessions?.current(sessionId) ?? (state.sessionId === sessionId ? state.session : null);
  }
  function repair(sessionId) {
    if (repairing) {
      repairAgain = true;
      return;
    }
    repairing = true;
    void (async () => {
      try {
        do {
          repairAgain = false;
          try {
            await readSession(sessionId);
          } catch (e) {
            console.error("[k-ID] could not re-read the session", e);
          }
        } while (repairAgain);
      } finally {
        repairing = false;
      }
    })();
  }
  async function readSession(sessionId) {
    const ticket = order.take(sessionId);
    const read = await client.sessionGet(sessionId, etag ?? void 0).catch((e) => {
      throw toKidError(e);
    });
    if (read.notModified || !read.session) return;
    if (!order.admit(sessionId, ticket)) {
      repair(sessionId);
      return;
    }
    etag = read.etag;
    if (state.sessionId === sessionId) commit({ session: read.session });
  }
  async function refreshSession() {
    const sessionId = state.sessionId;
    if (sessionId) await readSession(sessionId);
  }
  async function resume() {
    if (initial.sessionId) {
      try {
        const ticket = order.take(initial.sessionId);
        const read = await client.sessionGet(initial.sessionId);
        const session = admitRead(initial.sessionId, ticket, read);
        if (session) {
          commit({ status: "pass", rawChallengeStatus: "pass", session, sessionId: initial.sessionId });
          fetchSessionRequirements(session);
          return;
        }
        fail("error", "resumed session not found");
      } catch (e) {
        fail("error", e);
      }
      return;
    }
    if (initial.challengeId) {
      backoff = interval;
      watch(0);
    }
  }
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      unsubscribeSessions ??= options.sessions?.subscribe(adoptSession) ?? null;
      catchUpSession();
      if (resuming) {
        if (resumeStarted) rearm();
        else {
          resumeStarted = true;
          void resume();
        }
        return;
      }
      maybeFetchRequirements();
      maybeCheck();
      rearm();
    },
    configure(inputs) {
      if (resuming) return;
      prop.email = inputs.email;
      if (locked) {
        const jurisdictionChanged = inputs.jurisdiction !== void 0 && inputs.jurisdiction !== lockedJurisdiction;
        const ageChanged = inputs.age !== void 0 && !sameAge(inputs.age, lockedAge);
        if ((jurisdictionChanged || ageChanged) && !warnedLock) {
          warnedLock = true;
          console.warn("[k-ID] age/jurisdiction ignored: an active challenge already exists for this session.");
        }
        commit({ emailProvided: inputs.email !== void 0 });
        return;
      }
      prop.jurisdiction = inputs.jurisdiction;
      prop.age = inputs.age;
      maybeFetchRequirements();
      maybeCheck();
      commit({ emailProvided: inputs.email !== void 0 });
    },
    setJurisdiction(code) {
      if (locked) return;
      collected.jurisdiction = code;
      maybeFetchRequirements();
      maybeCheck();
      emit();
    },
    setAge(signal) {
      if (locked) return;
      collected.age = signal;
      maybeCheck();
      emit();
    },
    setEmail(email) {
      collected.email = email;
      emit();
    },
    submit,
    refreshParentCode,
    refreshSession: () => refreshSession(),
    declarationFailed(error) {
      commit({ status: "error", error: toKidError(error) });
    },
    sessionVerifyAge: () => verifyAge?.controller ?? null,
    destroy() {
      verifyAge?.controller.destroy();
      stopTimer();
      unsubscribeSessions?.();
      unsubscribeSessions = null;
      stream.stop();
      started = false;
    }
  };
}

// ../core-sdk-js/src/core/askWatcher.ts
var MIN_POLL_INTERVAL_MS3 = 3e4;
var MAX_POLL_BACKOFF_MS3 = 3e5;
function settingsChallengeKindOf(type) {
  if (!type) return null;
  if (type === "CHALLENGE_SESSION_UPGRADE_BY_AGE_ASSURANCE") return "ageAssurance";
  if (type === "CHALLENGE_SESSION_UPGRADE" || type.includes("PARENTAL_CONSENT")) return "parentalConsent";
  return null;
}
function createAskWatcher(options) {
  const { client } = options;
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h));
  const interval = Math.max(MIN_POLL_INTERVAL_MS3, options.pollIntervalMs ?? MIN_POLL_INTERVAL_MS3);
  let started = false;
  const asks = /* @__PURE__ */ new Map();
  const polling = /* @__PURE__ */ new Map();
  const rereads = /* @__PURE__ */ new Map();
  const streamed = /* @__PURE__ */ new Map();
  const fallbackDelays = /* @__PURE__ */ new Map();
  const generations = /* @__PURE__ */ new Map();
  const refreshing = /* @__PURE__ */ new Map();
  const listeners = /* @__PURE__ */ new Set();
  function emit() {
    for (const l of listeners) l();
  }
  function update(sessionId, patch) {
    const ask = asks.get(sessionId);
    if (!ask) return;
    asks.set(sessionId, { ...ask, ...patch });
    emit();
  }
  function pollingFor(sessionId) {
    let p = polling.get(sessionId);
    if (!p) {
      p = {
        backoff: interval,
        timer: null,
        inFlight: false,
        granted: false,
        stream: createChallengeWatch({
          client,
          now,
          onStatus: (status) => handleStatus(sessionId, streamed.get(sessionId) ?? "", status),
          onFallback: () => schedule(sessionId, fallbackDelays.get(sessionId) ?? interval)
        })
      };
      polling.set(sessionId, p);
    }
    return p;
  }
  function stopTimer(p) {
    if (p.timer !== null) {
      clearTimer(p.timer);
      p.timer = null;
    }
  }
  function schedule(sessionId, delay) {
    if (!started) return;
    const p = pollingFor(sessionId);
    stopTimer(p);
    p.timer = setTimer(() => void poll(sessionId), delay);
  }
  function watchAsk(sessionId, delay) {
    const ask = asks.get(sessionId);
    if (!started || !ask || ask.status !== "pending") return;
    fallbackDelays.set(sessionId, delay);
    streamed.set(sessionId, ask.challengeId);
    if (!pollingFor(sessionId).stream.start(ask.challengeId)) schedule(sessionId, delay);
  }
  const isCurrent = (sessionId, challengeId) => asks.get(sessionId)?.challengeId === challengeId;
  async function reread(sessionId) {
    const attached = rereads.get(sessionId);
    if (attached) return attached();
    const store = options.sessions;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const ticket = store?.order.take(sessionId) ?? 0;
        const read = await client.sessionGet(sessionId);
        if (!read.session) return "gone";
        if (!store) return read.session;
        if (store.order.admit(sessionId, ticket)) {
          store.publish(read.session);
          return read.session;
        }
      }
      return store?.current(sessionId) ?? null;
    } catch (e) {
      console.error("[k-ID] could not load the session", e);
      return null;
    }
  }
  async function finishGranted(sessionId, challengeId, p) {
    p.granted = true;
    const session = await reread(sessionId);
    if (!isCurrent(sessionId, challengeId)) return;
    if (!session) {
      p.backoff = Math.min(p.backoff * 2, MAX_POLL_BACKOFF_MS3);
      schedule(sessionId, p.backoff);
      return;
    }
    p.granted = false;
    if (session === "gone") {
      asks.delete(sessionId);
      emit();
      return;
    }
    const enabled = new Set(session.permissions.filter((x) => x.enabled).map((x) => x.name));
    const stillOff = asks.get(sessionId)?.permissions.filter((name) => !enabled.has(name)) ?? [];
    if (stillOff.length > 0) {
      update(sessionId, { status: "fail", permissions: stillOff });
      return;
    }
    asks.delete(sessionId);
    emit();
  }
  async function handleStatus(sessionId, challengeId, status) {
    const ask = asks.get(sessionId);
    if (!ask || ask.challengeId !== challengeId || ask.status !== "pending") return false;
    const p = pollingFor(sessionId);
    p.backoff = interval;
    if (ask.permissions.length === 0 && status.permissions?.length) {
      update(sessionId, { permissions: status.permissions });
    }
    const challengeKind = settingsChallengeKindOf(status.type);
    if (challengeKind && challengeKind !== ask.challengeKind) update(sessionId, { challengeKind });
    if (status.status === "PASS") {
      await finishGranted(sessionId, challengeId, p);
      return false;
    }
    if (status.status === "FAIL" || status.expiresAt && now() > Date.parse(status.expiresAt)) {
      update(sessionId, { status: "fail" });
      return false;
    }
    return true;
  }
  async function poll(sessionId) {
    const p = pollingFor(sessionId);
    p.timer = null;
    p.inFlight = true;
    try {
      await pollOnce(sessionId, p);
    } finally {
      p.inFlight = false;
    }
  }
  async function pollOnce(sessionId, p) {
    const ask = asks.get(sessionId);
    if (!ask || ask.status !== "pending") return;
    if (p.granted) return finishGranted(sessionId, ask.challengeId, p);
    try {
      const status = await client.challengeGetStatus(ask.challengeId);
      if (await handleStatus(sessionId, ask.challengeId, status)) schedule(sessionId, interval);
    } catch (e) {
      console.error("[k-ID] could not check for the grownup's answer; will retry", e);
      if (!isCurrent(sessionId, ask.challengeId)) return;
      p.backoff = Math.min(p.backoff * 2, MAX_POLL_BACKOFF_MS3);
      schedule(sessionId, p.backoff);
    }
  }
  return {
    get: (sessionId) => asks.get(sessionId) ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    watch(sessionId, challengeId, permissions, delay, challengeKind = null, parentCode = null, emailed = true) {
      asks.set(sessionId, {
        status: "pending",
        challengeId,
        permissions,
        challengeKind,
        parentCode,
        emailed,
        sendError: null
      });
      const p = pollingFor(sessionId);
      p.backoff = interval;
      p.granted = false;
      stopTimer(p);
      emit();
      watchAsk(sessionId, delay ?? interval);
    },
    begin(sessionId) {
      const generation = (generations.get(sessionId) ?? 0) + 1;
      generations.set(sessionId, generation);
      emit();
      return generation;
    },
    owns: (sessionId, generation) => generations.get(sessionId) === generation,
    refreshParentCode(sessionId, challengeId) {
      const running = refreshing.get(challengeId);
      if (running) return running;
      const refresh = (async () => {
        const res = await client.challengeGenerateOtp(challengeId).catch((e) => ({ ok: false, error: toKidError(e) }));
        if (!res.ok) {
          console.error("[k-ID] could not get a new parent code", res.error);
          return res;
        }
        const parentCode = parentCodeOf(res.otp);
        if (parentCode && asks.get(sessionId)?.challengeId === challengeId) update(sessionId, { parentCode });
        return { ok: true };
      })().finally(() => refreshing.delete(challengeId));
      refreshing.set(challengeId, refresh);
      return refresh;
    },
    setSendError(sessionId, challengeId, sendError) {
      if (asks.get(sessionId)?.challengeId === challengeId) update(sessionId, { sendError });
    },
    markEmailed(sessionId, challengeId) {
      const ask = asks.get(sessionId);
      if (ask?.challengeId !== challengeId || ask.status !== "pending") return false;
      update(sessionId, { emailed: true, sendError: null });
      return true;
    },
    clear(sessionId) {
      const p = polling.get(sessionId);
      if (p) {
        stopTimer(p);
        p.stream.stop();
      }
      if (asks.delete(sessionId)) emit();
    },
    attach(sessionId, fn) {
      rereads.set(sessionId, fn);
      return () => {
        if (rereads.get(sessionId) === fn) rereads.delete(sessionId);
      };
    },
    start() {
      if (started) return;
      started = true;
      for (const sessionId of asks.keys()) {
        const p = pollingFor(sessionId);
        if (!p.inFlight && !p.stream.active) watchAsk(sessionId, 0);
      }
    },
    stop() {
      for (const p of polling.values()) {
        stopTimer(p);
        p.stream.stop();
      }
      started = false;
    }
  };
}

// ../core-sdk-js/src/core/settings.ts
var PLAYER_EMAIL_NEEDED = "The player's email is needed to verify their age.";
var GROWNUP_EMAIL_NEEDED = "The grownup's email is needed to send the request.";
var NO_PARENT_CODE = "There is no code to replace.";
function samePermissions(a, b) {
  return a.length === b.length && a.every((name) => b.includes(name));
}
function createSettingsController(options) {
  const { client, initial, onChallenge } = options;
  const asks = options.asks ?? createAskWatcher({
    client,
    sessions: options.sessions,
    pollIntervalMs: options.pollIntervalMs,
    now: options.now,
    setTimer: options.setTimer,
    clearTimer: options.clearTimer
  });
  const ownsAsks = !options.asks;
  let started = false;
  let resumed = false;
  let etag = null;
  const order = options.sessions?.order ?? createSessionOrder();
  let rereading = false;
  let rereadAgain = false;
  let unsubscribeSessions = null;
  let unsubscribeAsks = null;
  let detachAsks = null;
  let local = initial.challengeId ? { status: "pending", permissions: [], challengeId: initial.challengeId, challengeKind: null, parentCode: null } : null;
  let localGeneration = null;
  let localError = null;
  let state = {
    session: null,
    isLoaded: false,
    error: null,
    challenge: challengeState(),
    askEmailed: askEmailed(),
    askError: askError()
  };
  function shownLocal() {
    return local && (localGeneration === null || asks.owns(initial.sessionId, localGeneration)) ? local : null;
  }
  function challengeState() {
    const shown = shownLocal();
    if (shown) return shown;
    const ask = asks.get(initial.sessionId);
    if (ask) {
      return {
        status: ask.status,
        permissions: ask.permissions,
        challengeId: ask.challengeId,
        challengeKind: ask.challengeKind,
        parentCode: ask.status === "pending" ? ask.parentCode : null
      };
    }
    return { status: "idle", permissions: [], challengeId: null, challengeKind: null, parentCode: null };
  }
  const listeners = /* @__PURE__ */ new Set();
  function emit() {
    for (const l of listeners) l();
  }
  function commit(patch) {
    const prev = state.session;
    state = { ...state, ...patch };
    dropSatisfiedFailure();
    emit();
    if (state.session && state.session !== prev) options.sessions?.publish(state.session);
  }
  function dropSatisfiedFailure() {
    if (!state.session) return;
    const on = new Set(state.session.permissions.filter((p) => p.enabled).map((p) => p.name));
    const satisfied = (names) => names.length > 0 && names.every((name) => on.has(name));
    if (local?.status === "error" && satisfied(local.permissions)) {
      local = null;
      localGeneration = null;
      localError = null;
      state = { ...state, challenge: challengeState(), askEmailed: askEmailed(), askError: askError() };
    }
    const ask = asks.get(initial.sessionId);
    if (ask?.status === "fail" && satisfied(ask.permissions)) asks.clear(initial.sessionId);
  }
  function adoptSession(session) {
    if (session === state.session || session.sessionId !== initial.sessionId) return;
    etag = null;
    commit({ session, isLoaded: true, error: null });
  }
  function catchUpSession() {
    const cached = state.session ? options.sessions?.current(initial.sessionId) : null;
    if (cached) adoptSession(cached);
  }
  function askEmailed() {
    const ask = shownLocal() ? null : asks.get(initial.sessionId);
    return ask?.status === "pending" && ask.emailed;
  }
  function askError() {
    const shown = shownLocal();
    if (shown) return shown.status === "error" ? localError : null;
    const ask = asks.get(initial.sessionId);
    return ask?.status === "pending" ? ask.sendError : null;
  }
  function syncChallenge() {
    commit({ challenge: challengeState(), askEmailed: askEmailed(), askError: askError() });
  }
  function setLocal(generation, next, error = null) {
    local = next;
    localGeneration = generation;
    localError = error;
    syncChallenge();
  }
  function commitSession(ticket, session, nextEtag) {
    if (!order.admit(initial.sessionId, ticket)) {
      void readAgain();
      return false;
    }
    etag = nextEtag;
    commit({ session, isLoaded: true, error: null });
    return true;
  }
  async function readAgain() {
    if (rereading) {
      rereadAgain = true;
      return;
    }
    rereading = true;
    try {
      do {
        rereadAgain = false;
        await loadSession();
      } while (rereadAgain);
    } finally {
      rereading = false;
    }
  }
  async function loadSession() {
    const ticket = order.take(initial.sessionId);
    try {
      const read = await client.sessionGet(initial.sessionId, etag ?? void 0);
      if (read.notModified) return state.session;
      if (!read.session) {
        commit({ error: read.notFound ?? toKidError(void 0) });
        return "gone";
      }
      return commitSession(ticket, read.session, read.etag) ? read.session : state.session;
    } catch (e) {
      console.error("[k-ID] could not load the session", e);
      commit({ error: toKidError(e) });
      return null;
    }
  }
  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      if (started) return;
      started = true;
      unsubscribeSessions ??= options.sessions?.subscribe(adoptSession) ?? null;
      catchUpSession();
      unsubscribeAsks ??= asks.subscribe(syncChallenge);
      detachAsks ??= asks.attach(initial.sessionId, loadSession);
      if (ownsAsks) asks.start();
      void loadSession();
      if (!resumed) {
        resumed = true;
        if (initial.challengeId && !asks.get(initial.sessionId)) {
          asks.watch(initial.sessionId, initial.challengeId, [], 0);
        }
        local = null;
        localGeneration = null;
      }
      syncChallenge();
    },
    async change(name, enabled) {
      const ticket = order.take(initial.sessionId);
      const res = await client.sessionChange(initial.sessionId, name, enabled);
      if (!res.ok) return { ok: false, error: res.error };
      commitSession(ticket, res.session, null);
      return { ok: true };
    },
    async upgrade(names, approverEmail) {
      const sessionId = initial.sessionId;
      const generation = asks.begin(sessionId);
      const owns = () => asks.owns(sessionId, generation);
      const shown = asks.get(sessionId);
      const emailTo = approverEmail || state.session?.hasApproverEmail !== false;
      if (emailTo && shown?.status === "pending" && !shown.emailed && samePermissions(shown.permissions, names)) {
        asks.setSendError(sessionId, shown.challengeId, null);
        const sent = await client.challengeSendEmail(shown.challengeId, approverEmail || void 0).catch((e) => ({ ok: false, error: toKidError(e) }));
        if (!sent.ok) {
          console.error("[k-ID] could not send the challenge email", sent.error);
          if (owns() && !approverEmail) asks.setSendError(sessionId, shown.challengeId, sent.error);
          return { ok: false, error: sent.error };
        }
        if (owns() && asks.markEmailed(sessionId, shown.challengeId)) onChallenge?.(shown.challengeId);
        return { ok: true };
      }
      asks.clear(sessionId);
      setLocal(generation, {
        status: "sending",
        permissions: names,
        challengeId: null,
        challengeKind: null,
        parentCode: null
      });
      let challengeKind = null;
      const fail = (challengeId, error) => {
        if (owns())
          setLocal(
            generation,
            { status: "error", permissions: names, challengeId, challengeKind, parentCode: null },
            error
          );
        return { ok: false, error };
      };
      const watch = (challengeId, parentCode, emailed, sendError) => {
        if (!owns()) return;
        local = null;
        asks.watch(sessionId, challengeId, names, void 0, challengeKind, parentCode, emailed);
        if (sendError) asks.setSendError(sessionId, challengeId, sendError);
      };
      try {
        const { challenge } = await client.sessionUpgrade(sessionId, names);
        if (!challenge) {
          await loadSession();
          if (owns()) setLocal(generation, null);
          return { ok: true };
        }
        challengeKind = settingsChallengeKindOf(challenge.type);
        if (challengeKind === "ageAssurance" && !approverEmail) {
          return fail(null, new KidError(0, "invalid_request", PLAYER_EMAIL_NEEDED, void 0));
        }
        const parentCode = challengeKind === "parentalConsent" ? parentCodeOf(challenge) : null;
        if (!approverEmail && state.session?.hasApproverEmail === false) {
          if (!parentCode) return fail(null, new KidError(0, "invalid_request", GROWNUP_EMAIL_NEEDED, void 0));
          watch(challenge.challengeId, parentCode, false, null);
          return { ok: true };
        }
        const sent = await client.challengeSendEmail(challenge.challengeId, approverEmail);
        if (!sent.ok) {
          if (parentCode) watch(challenge.challengeId, parentCode, false, sent.error);
          else fail(challenge.challengeId, sent.error);
          return { ok: false, error: sent.error };
        }
        if (owns()) onChallenge?.(challenge.challengeId);
        watch(challenge.challengeId, parentCode, true, null);
        return { ok: true };
      } catch (e) {
        console.error("[k-ID] could not start the settings challenge", e);
        return fail(null, toKidError(e));
      }
    },
    refreshParentCode() {
      const ask = asks.get(initial.sessionId);
      if (!ask?.parentCode || ask.status !== "pending") {
        return Promise.resolve({ ok: false, error: new KidError(0, "invalid_request", NO_PARENT_CODE, void 0) });
      }
      return asks.refreshParentCode(initial.sessionId, ask.challengeId);
    },
    async refresh() {
      await loadSession();
    },
    destroy() {
      if (ownsAsks) asks.stop();
      detachAsks?.();
      detachAsks = null;
      unsubscribeAsks?.();
      unsubscribeAsks = null;
      unsubscribeSessions?.();
      unsubscribeSessions = null;
      started = false;
    }
  };
}

// ../core-sdk-js/src/declare-retry.ts
var MAX_DECLARE_ATTEMPTS = 4;
var BASE_DELAY_MS = 250;
var MAX_DELAY_MS = 2e3;
var RETRYABLE_CODES = /* @__PURE__ */ new Set(["unavailable", "rate_limited"]);
function isRetryableDeclareError(error) {
  return error instanceof KidError && RETRYABLE_CODES.has(error.code);
}
function declareRetryDelayMs(attempt) {
  return Math.min(BASE_DELAY_MS * 2 ** (attempt - 1), MAX_DELAY_MS);
}
function isLiveKey(publishableKey) {
  return publishableKey.startsWith("kgp_live_");
}

// ../core-sdk-js/src/browser/deviceKey.ts
async function generateKey() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
  return { privateKey: pair.privateKey, publicJwk: { kty, crv, x, y } };
}
function isStoredKey(value) {
  const key = value;
  return key?.privateKey instanceof CryptoKey && key.privateKey.type === "private" && key.privateKey.algorithm.name === "ECDSA" && typeof key.publicJwk?.x === "string" && typeof key.publicJwk.y === "string";
}
var DB_NAME = "k-id-core";
var DB_STORE = "device-keys";
var DB_KEY = "dpop";
function settled(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function keyStoreFactory() {
  try {
    return globalThis.indexedDB ?? void 0;
  } catch {
    return void 0;
  }
}
function openKeyStore(factory) {
  return new Promise((resolve, reject) => {
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function readStoredKey(db) {
  return settled(db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(DB_KEY));
}
async function loadKey() {
  const factory = keyStoreFactory();
  if (!factory) return generateKey();
  let db;
  let stored;
  try {
    db = await openKeyStore(factory);
    stored = await readStoredKey(db);
  } catch {
    db?.close();
    return generateKey();
  }
  try {
    if (isStoredKey(stored)) return stored;
    const fresh = await generateKey();
    try {
      const keys = db.transaction(DB_STORE, "readwrite").objectStore(DB_STORE);
      await settled(stored === void 0 ? keys.add(fresh, DB_KEY) : keys.put(fresh, DB_KEY));
      return fresh;
    } catch {
      const winner = await readStoredKey(db).catch(() => void 0);
      return isStoredKey(winner) ? winner : fresh;
    }
  } finally {
    db.close();
  }
}
function createWebCryptoKeyProvider() {
  let shared = null;
  return {
    getKey() {
      shared ??= (async () => {
        const { privateKey, publicJwk } = await loadKey();
        return {
          publicJwk,
          async sign(data) {
            return new Uint8Array(
              await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, data)
            );
          }
        };
      })().catch((err) => {
        shared = null;
        throw err;
      });
      return shared;
    }
  };
}
var webCryptoKeyProvider = createWebCryptoKeyProvider();

// ../core-sdk-js/src/browser/page.ts
function pageBaseURI() {
  return typeof document === "undefined" ? void 0 : document.baseURI;
}

// ../core-sdk-js/src/browser/recaptcha.ts
var RECAPTCHA_SCRIPT = "https://www.google.com/recaptcha/enterprise.js?render=";
var CHECK_TIMEOUT_MS = 3e4;
var vendorGlobals = globalThis;
var scripts = /* @__PURE__ */ new Map();
function loadScript(src) {
  const cached = scripts.get(src);
  if (cached) return cached;
  const element = document.createElement("script");
  element.src = src;
  element.async = true;
  const load = {
    element,
    loaded: false,
    done: new Promise((resolve, reject) => {
      element.onload = () => {
        load.loaded = true;
        resolve();
      };
      element.onerror = () => {
        forgetScript(src, load);
        reject(new Error(`Could not load ${src}`));
      };
    })
  };
  scripts.set(src, load);
  document.head.appendChild(element);
  return load;
}
function forgetScript(src, load) {
  if (scripts.get(src) === load) scripts.delete(src);
  load.element.remove();
}
function withTimeout(work) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Bot check timed out")), CHECK_TIMEOUT_MS);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
async function recaptchaToken(hint) {
  const src = RECAPTCHA_SCRIPT + encodeURIComponent(hint.siteKey);
  const script = loadScript(src);
  let abandoned = false;
  try {
    return await withTimeout(
      script.done.then(() => {
        if (abandoned) throw new Error("Bot check abandoned");
        const enterprise = vendorGlobals.grecaptcha?.enterprise;
        if (!enterprise) throw new Error("reCAPTCHA Enterprise did not load");
        return new Promise((resolve, reject) => {
          enterprise.ready(() => {
            enterprise.execute(hint.siteKey, { action: hint.action ?? "" }).then(resolve, reject);
          });
        });
      })
    );
  } catch (err) {
    if (!script.loaded) forgetScript(src, script);
    throw err;
  } finally {
    abandoned = true;
  }
}
var scriptBotCheck = {
  async token(hint) {
    if (typeof document === "undefined") throw new Error("A bot check needs a page");
    return recaptchaToken(hint);
  }
};

// src/client.web.ts
function createClient2({ publishableKey, baseUrl, fetchImpl, deviceKeys, locale }) {
  return createClient({
    publishableKey,
    baseUrl,
    fetchImpl,
    deviceKeys: deviceKeys ?? webCryptoKeyProvider,
    botCheck: scriptBotCheck,
    baseURI: pageBaseURI,
    locale
  });
}

// src/react/focus.ts
function refreshedCodeFocus(where) {
  return where.web && where.focusOnButton ? "focus" : "announce";
}

// src/react/qr.ts
function qrRuns(url) {
  const modules = qrModules(url);
  const runs = [];
  modules.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < row.length && row[x]) x++;
      runs.push({ x: start, y, length: x - start });
    }
  });
  return { cells: modules.length, runs };
}

// src/react/settingsState.ts
function verifyAgeStep(res, sentEmail) {
  if (res.ok) return { step: "verify" };
  const code = res.error?.code ?? "unavailable";
  if (!sentEmail && code === "invalid_request") return { step: "email" };
  return { step: "verify", failed: code };
}
function permissionRow(permission) {
  if (permission.managedBy === "GUARDIAN") return "guardian";
  return permission.verifiedAgeThreshold !== void 0 && !permission.enabled ? "verifyAge" : "player";
}
function ageCheckFailed(challenge, name, failedCode) {
  return !failedCode && challenge.status === "fail" && challenge.challengeKind === "ageAssurance" && challenge.permissions.includes(name);
}
function verifyAgeAlert(challenge, name, failedCode, verifyAge, settings) {
  if (failedCode) return failedCode === "invalid_request" ? verifyAge.invalidEmail : verifyAge.error;
  return ageCheckFailed(challenge, name, failedCode) ? settings.ageCheckFailed : null;
}
var isOn = (permissions, name) => permissions.some((p) => p.name === name && p.enabled);
function unstage(staged, permissions) {
  const off = staged.filter((name) => !isOn(permissions, name));
  return off.length === staged.length ? staged : off;
}
function settled2(status) {
  return status === "error" || status === "fail";
}
function restage(challenge, grownupAsk, staged) {
  if (staged.length > 0) return staged;
  const again = challenge.status === "error" && grownupAsk || challenge.status === "fail" && challenge.challengeKind === "parentalConsent";
  return again ? challenge.permissions : staged;
}
function inFlight(challenge) {
  return challenge.status === "sending" || challenge.status === "pending";
}
function isAdded(challenge, staged, name) {
  return inFlight(challenge) ? challenge.permissions.includes(name) : staged.includes(name);
}
function waiting(challenge) {
  return challenge.status === "pending" && challenge.challengeKind !== "ageAssurance";
}
function askDisabled(challenge, retryEmail, asking) {
  return inFlight(challenge) && !retryEmail || asking;
}
function grownupFailure(challenge, grownupAsk, askError, permissions) {
  const shown = (grownupAsk || challenge.status === "fail" && challenge.challengeKind === null) && (settled2(challenge.status) || askError);
  if (!shown || challenge.permissions.every((name) => isOn(permissions, name))) return null;
  return challenge.status === "fail" ? "declined" : "failed";
}
function grownupMessage(failure, hasApproverEmail, failedCode, settings, askAnAdult) {
  if (failure === "declined") return settings.grownupDeclined;
  if (failure === null) return null;
  if (hasApproverEmail) return settings.error;
  return failedCode === "invalid_request" ? askAnAdult.invalidEmail : askAnAdult.error;
}
function announces(announced, message) {
  return announced !== message;
}

export {
  KidError,
  localKidError,
  createSessionStore,
  resumableChallengeId,
  createAgeGateController,
  createAskWatcher,
  createSettingsController,
  DEFAULT_STRINGS,
  mergeStrings,
  textDirection,
  format,
  localizeJurisdictions,
  JURISDICTIONS,
  MAX_DECLARE_ATTEMPTS,
  isRetryableDeclareError,
  declareRetryDelayMs,
  isLiveKey,
  createClient2 as createClient,
  refreshedCodeFocus,
  qrRuns,
  verifyAgeStep,
  permissionRow,
  ageCheckFailed,
  verifyAgeAlert,
  unstage,
  settled2 as settled,
  restage,
  inFlight,
  isAdded,
  waiting,
  askDisabled,
  grownupFailure,
  grownupMessage,
  announces
};
//# sourceMappingURL=chunk-VYRLTPEZ.js.map