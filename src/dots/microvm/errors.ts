export interface MicroVMErrorOptions {
  code: string;
  status?: number;
  requestId?: string;
  details?: unknown;
  cause?: unknown;
}

export class MicroVMError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly requestId?: string;
  readonly details?: unknown;

  constructor(message: string, options: MicroVMErrorOptions) {
    super(message);
    if (options.cause !== undefined) {
      (this as Error & { cause?: unknown }).cause = options.cause;
    }
    this.name = "MicroVMError";
    this.code = options.code;
    if (options.status !== undefined) this.status = options.status;
    if (options.requestId !== undefined) this.requestId = options.requestId;
    if (options.details !== undefined) this.details = options.details;
  }
}

export class MicroVMNotFoundError extends MicroVMError {
  constructor(
    message: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "NOT_FOUND" });
    this.name = "MicroVMNotFoundError";
  }
}

export class MicroVMConflictError extends MicroVMError {
  constructor(
    message: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "CONFLICT" });
    this.name = "MicroVMConflictError";
  }
}

export class MicroVMValidationError extends MicroVMError {
  constructor(
    message: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "VALIDATION" });
    this.name = "MicroVMValidationError";
  }
}

export class MicroVMForbiddenError extends MicroVMError {
  constructor(
    message: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "FORBIDDEN" });
    this.name = "MicroVMForbiddenError";
  }
}

/** No token, or a 401 from the API. */
export class MicroVMAuthenticationError extends MicroVMError {
  constructor(
    message: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "AUTHENTICATION" });
    this.name = "MicroVMAuthenticationError";
  }
}

/** A 5xx response. The operation may still have completed. */
export class MicroVMServiceError extends MicroVMError {
  constructor(
    message: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "SERVICE" });
    this.name = "MicroVMServiceError";
  }
}

export class MicroVMFeatureDisabledError extends MicroVMForbiddenError {
  readonly feature?: string;

  constructor(
    message: string,
    feature?: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, options);
    this.name = "MicroVMFeatureDisabledError";
    if (feature !== undefined) this.feature = feature;
  }
}

export class MicroVMRateLimitError extends MicroVMError {
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    retryAfterSeconds?: number,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "RATE_LIMITED" });
    this.name = "MicroVMRateLimitError";
    if (retryAfterSeconds !== undefined)
      this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class MicroVMTimeoutError extends MicroVMError {
  constructor(
    message: string,
    options: Omit<MicroVMErrorOptions, "code"> = {}
  ) {
    super(message, { ...options, code: "TIMEOUT" });
    this.name = "MicroVMTimeoutError";
  }
}

export class MicroVMFailedError extends MicroVMError {
  readonly state: string;
  readonly failureReason?: string;

  constructor(message: string, state: string, failureReason?: string) {
    super(message, { code: "FAILED" });
    this.name = "MicroVMFailedError";
    this.state = state;
    if (failureReason !== undefined) this.failureReason = failureReason;
  }
}

export class MicroVMCheckpointFailedError extends MicroVMError {
  readonly checkpointId: string;
  readonly failureReason?: string;

  constructor(checkpointId: string, failureReason?: string) {
    super(
      `Checkpoint ${checkpointId} failed${
        failureReason ? `: ${failureReason}` : ""
      }`,
      { code: "CHECKPOINT_FAILED" }
    );
    this.name = "MicroVMCheckpointFailedError";
    this.checkpointId = checkpointId;
    if (failureReason !== undefined) this.failureReason = failureReason;
  }
}

export class MissingTokenError extends MicroVMError {
  constructor() {
    super(
      "No DigitalOcean token. Set DIGITALOCEAN_ACCESS_TOKEN (also accepted: DIGITALOCEAN_TOKEN, DO_API_TOKEN) or pass config.token.",
      { code: "MISSING_TOKEN" }
    );
    this.name = "MissingTokenError";
  }
}

export class InvalidArgumentError extends MicroVMError {
  constructor(message: string) {
    super(message, { code: "INVALID_ARGUMENT" });
    this.name = "InvalidArgumentError";
  }
}

/* -------------------------------------------------------------------------- */
/* Response mapping                                                          */
/* -------------------------------------------------------------------------- */

interface ApiErrorBody {
  id?: unknown;
  code?: unknown;
  message?: unknown;
  request_id?: unknown;
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

export function errorFromResponse(
  status: number,
  body: unknown,
  headers: Headers
): MicroVMError {
  const record: ApiErrorBody =
    body !== null && typeof body === "object" ? (body as ApiErrorBody) : {};
  const code =
    stringField(record.code) ?? stringField(record.id) ?? `HTTP_${status}`;
  const message =
    stringField(record.message) ?? `DigitalOcean API returned HTTP ${status}`;
  const requestId = stringField(record.request_id);
  const retryAfter = parseRetryAfterHeader(headers.get("retry-after"));

  if (status === 404) {
    return new MicroVMNotFoundError(message, {
      status,
      requestId,
      details: body,
    });
  }
  if (status === 409) {
    return new MicroVMConflictError(message, {
      status,
      requestId,
      details: body,
    });
  }
  if (status === 429) {
    return new MicroVMRateLimitError(message, retryAfter, {
      status,
      requestId,
      details: body,
    });
  }
  if (status === 401) {
    return new MicroVMAuthenticationError(message, {
      status,
      requestId,
      details: body,
    });
  }
  if (status === 403) {
    const feature = featureFromMessage(message);
    if (feature !== undefined) {
      return new MicroVMFeatureDisabledError(message, feature, {
        status,
        requestId,
        details: body,
      });
    }
    return new MicroVMForbiddenError(message, {
      status,
      requestId,
      details: body,
    });
  }
  if (status === 400 || status === 422) {
    return new MicroVMValidationError(message, {
      status,
      requestId,
      details: body,
    });
  }
  if (status >= 500) {
    return new MicroVMServiceError(message, {
      status,
      requestId,
      details: body,
    });
  }
  return new MicroVMError(message, { code, status, requestId, details: body });
}

function parseRetryAfterHeader(value: string | null): number | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const seconds = Number(trimmed);
  return Number.isSafeInteger(seconds) ? seconds : undefined;
}

function featureFromMessage(message: string): string | undefined {
  const match = /feature\s+([a-z0-9_]+)/i.exec(message);
  if (match?.[1] !== undefined) return match[1];
  if (/not enabled|disabled/i.test(message)) {
    const quoted = /[`"']([a-z0-9_]+)[`"']/i.exec(message);
    if (quoted?.[1] !== undefined) return quoted[1];
  }
  return undefined;
}

export function isBusyError(error: unknown): boolean {
  if (error instanceof MicroVMConflictError) return true;
  if (error instanceof MicroVMValidationError) {
    return /still being captured|while creating|in progress|retry/i.test(
      error.message
    );
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* Generated-client error mapping                                             */
/* -------------------------------------------------------------------------- */

interface GeneratedErrorShape {
  responseStatusCode?: number;
  responseHeaders?: Record<string, string[]>;
  messageEscaped?: string | null;
  message?: string;
  id?: string | null;
  requestId?: string | null;
}

const TIMEOUT_CODES = new Set([
  "ETIMEDOUT",
  "ESOCKETTIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
]);

interface ErrorLike {
  name?: string;
  code?: unknown;
  message?: string;
  cause?: unknown;
}

function causes(err: unknown): ErrorLike[] {
  const chain: ErrorLike[] = [];
  for (
    let current: unknown = err;
    current && typeof current === "object" && chain.length < 5;
    current = (current as ErrorLike).cause
  ) {
    chain.push(current as ErrorLike);
  }
  return chain;
}

/**
 * Converts a request that got no HTTP response (refused or reset connection,
 * DNS failure, timeout) into a typed error. Returns undefined for anything
 * else, including an abort the caller asked for with their own signal.
 */
function networkError(err: unknown): MicroVMError | undefined {
  const chain = causes(err);
  const first = chain[0];
  if (!first) return undefined;
  if (first.name === "AbortError") return undefined;
  const codes = chain.map((entry) => String(entry.code ?? ""));
  const timedOut =
    first.name === "TimeoutError" ||
    chain.some(
      (entry) =>
        entry.name === "TimeoutError" ||
        entry.name === "HeadersTimeoutError" ||
        entry.name === "BodyTimeoutError" ||
        entry.name === "ConnectTimeoutError"
    ) ||
    codes.some((code) => TIMEOUT_CODES.has(code));
  const isFetchFailure = first.name === "TypeError" && chain.length > 1;
  const hasNetworkCode = codes.some((code) =>
    /^(E[A-Z]+|UND_ERR_[A-Z_]+)$/.test(code)
  );
  if (!timedOut && !isFetchFailure && !hasNetworkCode) return undefined;
  const inner = chain[chain.length - 1];
  const detail = (
    chain.length > 1 ? inner?.message || inner?.code : first.message || first.name
  ) as string | undefined;
  const text = String(detail || first.message || "unknown error")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return timedOut
    ? new MicroVMTimeoutError(`the request to the microvm API timed out: ${text}`)
    : new MicroVMError(
        `could not complete the request to the microvm API: ${text}`,
        { code: "NETWORK" }
      );
}

/** Converts what the generated client throws into a typed error. */
export function toMicroVMError(err: unknown): unknown {
  if (err instanceof MicroVMError) return err;
  const network = networkError(err);
  if (network) return network;
  const api = err as GeneratedErrorShape;
  const status = api?.responseStatusCode;
  if (typeof status !== "number") return err;

  let retryAfter: number | undefined;
  let requestId = api.requestId ?? undefined;
  for (const [key, values] of Object.entries(api.responseHeaders ?? {})) {
    const name = key.toLowerCase();
    if (name === "retry-after" && /^\d+$/.test(values[0] ?? "")) {
      retryAfter = Number(values[0]);
    }
    if (name === "x-request-id" && values[0]) requestId = values[0];
  }
  return errorForStatus(
    status,
    api.messageEscaped || api.message || `HTTP ${status}`,
    api.id ?? undefined,
    requestId,
    retryAfter
  );
}

function errorForStatus(
  status: number,
  message: string,
  code?: string,
  requestId?: string,
  retryAfter?: number
): MicroVMError {
  if (status === 404) {
    return new MicroVMNotFoundError(message, { status, requestId });
  }
  if (status === 409) {
    return new MicroVMConflictError(message, { status, requestId });
  }
  if (status === 429) {
    return new MicroVMRateLimitError(message, retryAfter, {
      status,
      requestId,
    });
  }
  if (status === 401) {
    return new MicroVMAuthenticationError(message, { status, requestId });
  }
  if (status === 403) {
    const feature = featureFromMessage(message);
    if (feature !== undefined) {
      return new MicroVMFeatureDisabledError(message, feature, {
        status,
        requestId,
      });
    }
    return new MicroVMForbiddenError(message, { status, requestId });
  }
  if (status === 400 || status === 422) {
    return new MicroVMValidationError(message, { status, requestId });
  }
  if (status >= 500) {
    return new MicroVMServiceError(message, { status, requestId });
  }
  return new MicroVMError(message, {
    code: code ?? `HTTP_${status}`,
    status,
    requestId,
  });
}

/** Runs a generated-client call and rethrows its failure as a typed error. */
export async function call<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (err) {
    throw toMicroVMError(err);
  }
}

/** Unwraps a field the API always returns, failing loudly if it did not. */
export function required<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new MicroVMError(
      `the API response did not include ${what}`,
      { code: "INVALID_RESPONSE" }
    );
  }
  return value;
}
