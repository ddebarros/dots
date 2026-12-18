/**
 * Shared connection for the hand-written MicroVM SDK.
 *
 * Every JSON call goes through the generated DoTS client, so paths,
 * serialization, auth, and User-Agent stay owned by the generated client. The
 * only exception is the read-only image catalog, which is newer than the
 * bundled generated client; it reuses the same token and gateway guard.
 */
import {
  FetchRequestAdapter,
  KiotaClientFactory,
} from "@microsoft/kiota-http-fetchlibrary";
import {
  createDigitalOceanClient,
  type DigitalOceanClient,
} from "../digitalOceanClient.js";
import { DigitalOceanApiKeyAuthenticationProvider } from "../DigitalOceanApiKeyAuthenticationProvider.js";
import {
  errorFromResponse,
  MissingTokenError,
  MicroVMError,
} from "./errors.js";

/** Connection options, accepted by every static resource method and {@link MicroVMClient}. */
export interface ClientOptions {
  /** A DigitalOcean API token. Defaults to DIGITALOCEAN_ACCESS_TOKEN. */
  token?: string;
  /** The API origin. Defaults to DIGITALOCEAN_API_URL, then https://api.digitalocean.com. */
  apiUrl?: string;
}

const CONNECTION_KEYS = new Set(["token", "apiUrl"]);

/** Throws on an option the SDK does not support, rather than dropping it silently. */
export function rejectUnknownOptions(
  opts: object,
  allowed: Iterable<string>,
  where: string
): void {
  const ok = new Set([...allowed, ...CONNECTION_KEYS]);
  const bad = Object.keys(opts).filter(
    (key) =>
      !ok.has(key) &&
      (opts as Record<string, unknown>)[key] !== undefined
  );
  if (bad.length > 0) {
    throw new MicroVMError(
      `${where}: unsupported option${bad.length > 1 ? "s" : ""} ${bad.join(", ")}`,
      { code: "INVALID_ARGUMENT" }
    );
  }
}

/** How {@link guardedFetch} retries a non-JSON gateway answer on an idempotent request. */
export const gatewayRetry = {
  attempts: 3,
  baseDelayMs: 500,
  maxDelayMs: 10_000,
};

const GATEWAY_RETRY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
/** Never retried: a retried create can start a second, untracked MicroVM. */
const IDEMPOTENT = new Set(["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]);

/**
 * fetch for the generated client, with one guard: MicroVM endpoints answer
 * JSON, except file reads, which return application/octet-stream. Any other
 * content type means something else replied (a gateway's HTML 502 page, a
 * proxy, a route that is not deployed). Kiota would fail on that with
 * "Content type text/html does not have a factory registered", which hides the
 * status. This raises the usual typed error with the status and the start of
 * the body instead.
 */
export async function guardedFetch(
  input: Parameters<typeof fetch>[0],
  init?: RequestInit
): Promise<Response> {
  const method = (init?.method ?? "GET").toUpperCase();
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(input, init);
    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    if (
      response.status === 204 ||
      type === "" ||
      type.includes("json") ||
      (response.ok && type.includes("application/octet-stream"))
    ) {
      return response;
    }
    if (
      attempt < gatewayRetry.attempts &&
      IDEMPOTENT.has(method) &&
      GATEWAY_RETRY_STATUSES.has(response.status)
    ) {
      await response.body?.cancel().catch(() => undefined);
      await new Promise((resolve) =>
        setTimeout(resolve, retryDelayMs(response, attempt))
      );
      continue;
    }
    throw await gatewayError(response, type);
  }
}

function retryDelayMs(response: Response, attempt: number): number {
  const after = Number(response.headers.get("retry-after"));
  const ms =
    Number.isFinite(after) && after > 0
      ? after * 1000
      : gatewayRetry.baseDelayMs * 2 ** (attempt - 1);
  return Math.min(ms, gatewayRetry.maxDelayMs);
}

async function gatewayError(
  response: Response,
  type: string
): Promise<MicroVMError> {
  const body = (await response.clone().text().catch(() => ""))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  return errorFromResponse(
    response.status,
    {
      message: `unexpected ${type.split(";")[0]} response (HTTP ${response.status})${
        body ? `: ${body}` : ""
      }`,
    },
    response.headers
  );
}

/**
 * The generated client every JSON call goes through, plus the token and base
 * URL the raw image-catalog calls need.
 */
export interface Connection {
  client: DigitalOceanClient;
  token: string;
  baseUrl: string;
}

/** Resolves the token and builds the {@link Connection}. */
export function connect(
  opts: ClientOptions = {},
  env: NodeJS.ProcessEnv = process.env
): Connection {
  const token = (
    opts.token ??
    env.DIGITALOCEAN_ACCESS_TOKEN ??
    env.DIGITALOCEAN_TOKEN ??
    env.DO_API_TOKEN
  )?.trim();
  if (!token) {
    throw new MissingTokenError();
  }
  const authProvider = new DigitalOceanApiKeyAuthenticationProvider(token);
  const adapter = new FetchRequestAdapter(
    authProvider,
    undefined,
    undefined,
    KiotaClientFactory.create(guardedFetch)
  );
  const baseUrl = (
    opts.apiUrl ??
    env.DIGITALOCEAN_API_URL ??
    "https://api.digitalocean.com"
  ).replace(/\/+$/, "");
  adapter.baseUrl = baseUrl;
  return {
    client: createDigitalOceanClient(adapter),
    token,
    baseUrl,
  };
}

/**
 * Sends a raw authenticated GET. Used only for the image catalog, whose paths
 * are newer than the bundled generated client. The gateway guard and typed
 * errors are the same ones the generated client uses.
 */
export async function requestJson<T>(
  conn: Connection,
  path: string,
  query: Record<string, string | number | undefined> = {}
): Promise<T> {
  const url = new URL(`${conn.baseUrl}${path}`);
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const response = await guardedFetch(url.toString(), {
    method: "GET",
    headers: {
      authorization: `Bearer ${conn.token}`,
      accept: "application/json",
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => undefined);
    throw errorFromResponse(response.status, body, response.headers);
  }
  return (await response.json()) as T;
}
