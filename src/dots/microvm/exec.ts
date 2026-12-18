import type { Exec_request } from "../models/index.js";
import type { Connection } from "./config.js";
import {
  call,
  InvalidArgumentError,
  MicroVMFeatureDisabledError,
} from "./errors.js";
import type { ExecOptions, ExecResult } from "./types.js";

const EXEC_TIMEOUT_MS = 60_000;

/**
 * Runs argv directly, not through a shell. The API caps a command at 60
 * seconds, stdin is closed, and a paused MicroVM auto-resumes first.
 */
export async function execOn(
  conn: Connection,
  id: string,
  argv: string[],
  opts: ExecOptions = {}
): Promise<ExecResult> {
  if (!Array.isArray(argv) || argv.length === 0) {
    throw new InvalidArgumentError("exec requires a non-empty argv array");
  }
  if (opts.timeoutMs !== undefined && opts.timeoutMs > EXEC_TIMEOUT_MS) {
    throw new InvalidArgumentError("exec is capped at 60 seconds by the API");
  }

  const encoding = opts.encoding ?? "utf-8";
  const body: Exec_request = {
    argv,
    ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
    outputEncoding: encoding,
  };
  const client = conn.client;
  const raw = await call(() =>
    client.v2.microvms.byMicrovm_id(id).exec.post(body)
  );

  return {
    stdout: raw?.stdout ?? "",
    stderr: raw?.stderr ?? "",
    exitCode: raw?.exitCode ?? 0,
    encoding: raw?.outputEncoding ?? encoding,
    truncated: raw?.truncated ?? false,
  };
}

/** Convenience for callers expecting shell semantics. Requires /bin/sh. */
export function shellOn(
  conn: Connection,
  id: string,
  command: string,
  opts: ExecOptions = {}
): Promise<ExecResult> {
  return execOn(conn, id, ["/bin/sh", "-lc", command], opts);
}

/** Throws when a team-level feature flag is off. */
export async function assertFeatureOn(
  conn: Connection,
  name: string
): Promise<void> {
  const options = await call(() =>
    conn.client.v2.microvms.optionsPath.get()
  );
  const feature = options?.features?.find((entry) => entry.name === name);
  if (feature?.enabled !== true) {
    throw new MicroVMFeatureDisabledError(
      `Feature ${name} is not enabled for this team`,
      name
    );
  }
}
