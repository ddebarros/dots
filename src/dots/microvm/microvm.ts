import type {
  Microvm_create,
  Microvm_egress_policy,
  Microvm_update,
  Resource_response,
  Resource_signals_update_request,
} from "../models/index.js";
import {
  connect,
  rejectUnknownOptions,
  type ClientOptions,
  type Connection,
} from "./config.js";
import {
  call,
  InvalidArgumentError,
  isBusyError,
  MicroVMFailedError,
  MicroVMTimeoutError,
  required,
} from "./errors.js";
import { assertFeatureOn, execOn, shellOn } from "./exec.js";
import {
  createCheckpoint,
  deleteCheckpoint,
  listCheckpoints,
  type Checkpoint,
  type CheckpointCreateOptions,
  type CheckpointListOptions,
} from "./checkpoints.js";
import { addUrlOn, removeUrlOn } from "./ingress.js";
import {
  createAccessTokenOn,
  listAccessTokensOn,
  revokeAccessTokenOn,
  type AccessTokenInfo,
  type CreateAccessTokenResult,
} from "./accessTokens.js";
import { Files } from "./files.js";
import { buildLogSearchBody, searchLogsOn } from "./logs.js";
import {
  buildMetricQueries,
  normalizeMetrics,
  toPromMatrix,
} from "./metrics.js";
import { Pages, nextPageToken } from "./pages.js";
import {
  getImageOn,
  listImageCategoriesOn,
  listImagesOn,
} from "./images.js";
import {
  toMicroVMInfo,
  toMicroVMOptionsInfo,
  type AddURLOptions,
  type CreateMicroVMOptions,
  type EgressPolicyInput,
  type ExecOptions,
  type ExecResult,
  type GetMicroVMImageOptions,
  type ListMicroVMImagesFilter,
  type ListMicroVMsFilter,
  type LogEntry,
  type LogsOptions,
  type MetricMatrices,
  type MetricsOptions,
  type MicroVMImageInfo,
  type MicroVMImageCategory,
  type MicroVMImageList,
  type MicroVMInfo,
  type MicroVMMetrics,
  type MicroVMOptionsInfo,
  type MicroVMState,
  type MicroVMUrlInfo,
  type SetTelemetryOptions,
  type TelemetryState,
  type UpdateMicroVMOptions,
  type WaitOptions,
} from "./types.js";
import {
  parsePromDuration,
  sleep,
  toUnixSeconds,
  toUrn,
  validateImageSlug,
} from "./utils.js";

const CREATE_KEYS = [
  "name",
  "source",
  "idleTimeout",
  "autoResume",
  "httpPort",
  "httpProtocol",
  "ports",
  "env",
  "tags",
  "projectId",
  "ingress",
  "networking",
  "vpcUuid",
  "egress",
  "command",
  "entrypoint",
  "privileged",
  "waitUntilRunning",
  "waitUntilEndpoint",
  "timeoutMs",
];
const LIST_KEYS = ["region", "name", "tag", "page", "perPage"];

/**
 * A handle to one MicroVM.
 *
 * Every JSON call goes through the generated DoTS client. The class adds
 * input validation, response mapping, and waiters for the asynchronous
 * lifecycle operations.
 */
export class MicroVM {
  /** The record as last returned by the API. Call {@link getInfo} to refresh it. */
  info: MicroVMInfo;

  /** Read and write files in this MicroVM. */
  readonly files: Files;

  private readonly conn: Connection;

  private constructor(conn: Connection, info: MicroVMInfo) {
    this.conn = conn;
    this.info = info;
    this.files = new Files(conn, info.id);
  }

  /* ---------------------------------------------------------------------- */
  /* Factories                                                              */
  /* ---------------------------------------------------------------------- */

  /** Creates a MicroVM. Resolves once it is running by default. */
  static async create(opts: CreateMicroVMOptions): Promise<MicroVM> {
    rejectUnknownOptions(opts, CREATE_KEYS, "MicroVM.create");
    const body = toCreateRequest(opts);
    const conn = connect(opts);
    const res = await call(() => conn.client.v2.microvms.post(body));
    const vm = new MicroVM(
      conn,
      toMicroVMInfo(required(res?.microvm, "the MicroVM"))
    );
    if (opts.waitUntilRunning !== false) {
      await vm.waitUntilRunning({ timeoutMs: opts.timeoutMs });
    }
    if (opts.ingress !== false && opts.waitUntilEndpoint !== false) {
      await vm.waitUntilEndpoint({ timeoutMs: opts.timeoutMs });
    }
    return vm;
  }

  /** Fetches a MicroVM by id. */
  static async get(
    id: string,
    opts: ClientOptions = {}
  ): Promise<MicroVM> {
    const conn = connect(opts);
    return MicroVM.getWith(conn, id);
  }

  /** Fetches a MicroVM and resumes it when it is paused. */
  static async connect(
    id: string,
    opts: ClientOptions = {}
  ): Promise<MicroVM> {
    const vm = await MicroVM.get(id, opts);
    if (vm.state === "paused") await vm.resume();
    return vm;
  }

  /** Lists the team's MicroVMs, one page at a time. */
  static list(opts: ListMicroVMsFilter = {}): Pages<MicroVM> {
    rejectUnknownOptions(opts, LIST_KEYS, "MicroVM.list");
    const conn = connect(opts);
    return new Pages(async (token) => {
      const page = token === undefined ? (opts.page ?? 1) : Number(token);
      const res = await call(() =>
        conn.client.v2.microvms.get({
          queryParameters: {
            ...(opts.region === undefined ? {} : { region: opts.region }),
            ...(opts.name === undefined ? {} : { name: opts.name }),
            ...(opts.tag === undefined ? {} : { tagName: opts.tag }),
            page,
            ...(opts.perPage === undefined ? {} : { perPage: opts.perPage }),
          },
        })
      );
      const items = (res?.microvms ?? []).map(
        (microvm) => new MicroVM(conn, toMicroVMInfo(microvm))
      );
      return {
        items,
        next: nextPageToken(res?.meta?.total, page, opts.perPage, items.length),
      };
    }, opts.page === undefined ? undefined : String(opts.page));
  }

  /** Returns team limits, sizes, prices, and feature flags. */
  static async options(
    opts: ClientOptions = {}
  ): Promise<MicroVMOptionsInfo> {
    const conn = connect(opts);
    return MicroVM.optionsWith(conn);
  }

  /** @internal */
  static async optionsWith(conn: Connection): Promise<MicroVMOptionsInfo> {
    const res = await call(() => conn.client.v2.microvms.optionsPath.get());
    return toMicroVMOptionsInfo(required(res, "the options"));
  }

  /** Lists the managed MicroVM image categories. */
  static listImageCategories(
    opts: ClientOptions = {}
  ): Promise<MicroVMImageCategory[]> {
    return listImageCategoriesOn(connect(opts));
  }

  /** Lists the newest published version of each managed MicroVM image. */
  static listImages(
    filter: ListMicroVMImagesFilter = {}
  ): Promise<MicroVMImageList> {
    return listImagesOn(connect(filter), filter);
  }

  /** Reads one managed MicroVM image, including pinable versions. */
  static getImage(
    slug: string,
    opts: GetMicroVMImageOptions = {}
  ): Promise<MicroVMImageInfo> {
    return getImageOn(connect(opts), slug, opts);
  }

  /** @internal */
  private static async getWith(
    conn: Connection,
    id: string
  ): Promise<MicroVM> {
    const res = await call(() =>
      conn.client.v2.microvms.byMicrovm_id(id).get()
    );
    return new MicroVM(
      conn,
      toMicroVMInfo(required(res?.microvm, "the MicroVM"))
    );
  }

  /* ---------------------------------------------------------------------- */
  /* State                                                                  */
  /* ---------------------------------------------------------------------- */

  get id(): string {
    return this.info.id;
  }

  get state(): MicroVMState {
    return this.info.state;
  }

  get region(): string {
    return this.info.region;
  }

  get name(): string {
    return this.info.name;
  }

  get endpoint(): string | undefined {
    return this.info.urls?.find((url) => url.isDefault)?.hostname;
  }

  get failureReason(): string | undefined {
    return this.info.failureReason;
  }

  /** Reads the MicroVM again and returns its record. */
  async getInfo(): Promise<MicroVMInfo> {
    await this.refresh();
    return this.info;
  }

  /** Re-reads the MicroVM from the API. */
  async refresh(): Promise<this> {
    const res = await call(() =>
      this.conn.client.v2.microvms.byMicrovm_id(this.info.id).get()
    );
    this.info = toMicroVMInfo(required(res?.microvm, "the MicroVM"));
    return this;
  }

  /** True when the MicroVM is running right now. Reads the API. */
  async isRunning(): Promise<boolean> {
    return (await this.getInfo()).state === "running";
  }

  /** Pause and resume return the base record, which omits tags. Merge it. */
  private mergeInfo(next: MicroVMInfo): void {
    this.info = { ...this.info, ...next };
  }

  /* ---------------------------------------------------------------------- */
  /* Waiters                                                                */
  /* ---------------------------------------------------------------------- */

  async waitUntilRunning(opts: WaitOptions = {}): Promise<this> {
    return this.waitForState(["running"], "running", opts);
  }

  async waitUntilPaused(opts: WaitOptions = {}): Promise<this> {
    return this.waitForState(["paused"], "paused", opts);
  }

  async waitUntilTerminated(opts: WaitOptions = {}): Promise<this> {
    return this.waitForState(["terminated"], "terminated", opts);
  }

  /** The default URL is empty and PENDING until provisioning finishes. */
  async waitUntilEndpoint(opts: WaitOptions = {}): Promise<this> {
    const deadline = Date.now() + (opts.timeoutMs ?? 120_000);
    const poll = opts.pollIntervalMs ?? 1_000;
    for (;;) {
      const endpoint = this.info.urls?.find(
        (url) => url.isDefault && url.hostname.length > 0 && url.status === "ACTIVE"
      );
      if (endpoint !== undefined) return this;
      if (this.state === "failed") {
        throw new MicroVMFailedError(
          `MicroVM ${this.id} failed: ${
            this.failureReason ?? "unknown reason"
          }`,
          this.state,
          this.failureReason
        );
      }
      if (Date.now() >= deadline) {
        throw new MicroVMTimeoutError(
          `Timed out waiting for endpoint on MicroVM ${this.id}`
        );
      }
      await sleep(poll);
      await this.refresh();
    }
  }

  private async waitForState(
    targets: readonly MicroVMState[],
    what: string,
    opts: WaitOptions
  ): Promise<this> {
    const deadline = Date.now() + (opts.timeoutMs ?? 120_000);
    const poll = opts.pollIntervalMs ?? 1_000;
    for (;;) {
      if (targets.includes(this.state)) return this;
      if (this.state === "failed") {
        throw new MicroVMFailedError(
          `MicroVM ${this.id} failed: ${
            this.failureReason ?? "unknown reason"
          }`,
          this.state,
          this.failureReason
        );
      }
      if (Date.now() >= deadline) {
        throw new MicroVMTimeoutError(
          `Timed out waiting for MicroVM ${this.id} to be ${what} (state: ${this.state})`
        );
      }
      await sleep(poll);
      await this.refresh();
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Lifecycle                                                              */
  /* ---------------------------------------------------------------------- */

  async pause(): Promise<this> {
    const res = await call(() =>
      this.conn.client.v2.microvms.byMicrovm_id(this.info.id).pause.post()
    );
    this.mergeInfo(toMicroVMInfo(required(res?.microvm, "the MicroVM")));
    if (this.state === "pausing") await this.waitUntilPaused();
    return this;
  }

  async resume(): Promise<this> {
    const res = await call(() =>
      this.conn.client.v2.microvms.byMicrovm_id(this.info.id).resume.post()
    );
    this.mergeInfo(toMicroVMInfo(required(res?.microvm, "the MicroVM")));
    if (this.state === "resuming") await this.waitUntilRunning();
    return this;
  }

  async update(patch: UpdateMicroVMOptions): Promise<this> {
    const body: Microvm_update = {};
    if (patch.name !== undefined) body.name = patch.name;
    if (patch.tags !== undefined) body.tags = patch.tags;
    if (patch.idleTimeout !== undefined) {
      body.autoPause = { idleTimeout: patch.idleTimeout };
    }
    if (Object.keys(body).length === 0) {
      throw new InvalidArgumentError(
        "update requires name, tags, or idleTimeout"
      );
    }
    const res = await call(() =>
      this.conn.client.v2.microvms
        .byMicrovm_id(this.info.id)
        .patch(body)
    );
    this.info = toMicroVMInfo(required(res?.microvm, "the MicroVM"));
    return this;
  }

  async delete(opts: WaitOptions = {}): Promise<void> {
    const deadline = Date.now() + (opts.timeoutMs ?? 120_000);
    const poll = opts.pollIntervalMs ?? 1_000;
    for (;;) {
      try {
        await call(() =>
          this.conn.client.v2.microvms.byMicrovm_id(this.info.id).delete()
        );
        this.info = { ...this.info, state: "terminated" };
        return;
      } catch (error) {
        // Delete returns 400 while creating or while a checkpoint is captured.
        if (!isBusyError(error) || Date.now() >= deadline) throw error;
        await sleep(poll);
      }
    }
  }

  /* ---------------------------------------------------------------------- */
  /* Checkpoints                                                            */
  /* ---------------------------------------------------------------------- */

  checkpoint(opts: CheckpointCreateOptions = {}): Promise<Checkpoint> {
    return createCheckpoint(
      this.conn,
      this.info.id,
      opts,
      "MicroVM.checkpoint"
    );
  }

  listCheckpoints(
    opts: Omit<CheckpointListOptions, "microvmId" | keyof ClientOptions> = {}
  ): Pages<Checkpoint> {
    return listCheckpoints(
      this.conn,
      { ...opts, microvmId: this.info.id },
      "MicroVM.listCheckpoints"
    );
  }

  deleteCheckpoint(checkpointId: string): Promise<boolean> {
    return deleteCheckpoint(this.conn, checkpointId);
  }

  /* ---------------------------------------------------------------------- */
  /* Execution                                                              */
  /* ---------------------------------------------------------------------- */

  exec(argv: string[], opts: ExecOptions = {}): Promise<ExecResult> {
    return execOn(this.conn, this.info.id, argv, opts);
  }

  /** Convenience for callers expecting shell semantics. Requires /bin/sh. */
  shell(command: string, opts: ExecOptions = {}): Promise<ExecResult> {
    return shellOn(this.conn, this.info.id, command, opts);
  }

  /* ---------------------------------------------------------------------- */
  /* Observability                                                          */
  /* ---------------------------------------------------------------------- */

  async metrics(options: MetricsOptions): Promise<MicroVMMetrics> {
    const step = options.step ?? "1m";
    parsePromDuration(step);
    const start = toUnixSeconds(options.start);
    const end = toUnixSeconds(options.end);
    if (!(start < end)) {
      throw new InvalidArgumentError("metrics requires start before end");
    }

    const queries = buildMetricQueries(this.info.id, step);
    const region = this.region;
    const conn = this.conn;
    const entries = await Promise.all(
      (Object.entries(queries) as Array<[keyof typeof queries, string]>).map(
        async ([key, query]) => {
          const response = await call(() =>
            conn.client.v2.insights.query
              .byRegion(region)
              .prom.api.v1.query_range.get({
                queryParameters: {
                  query,
                  start: String(start),
                  end: String(end),
                  step,
                },
              })
          );
          return [key, toPromMatrix(response)] as const;
        }
      )
    );

    return normalizeMetrics(
      Object.fromEntries(entries) as MetricMatrices,
      this.info,
      options,
      options.series !== false
    );
  }

  /** Lifecycle logs. Logs are opt-in; enable them with setTelemetry first. */
  logs(options: LogsOptions): Promise<LogEntry[]> {
    return searchLogsOn(
      this.conn,
      this.region,
      buildLogSearchBody(this.info.id, options)
    );
  }

  async telemetry(): Promise<TelemetryState> {
    const res = await call(() =>
      this.conn.client.v2.insights.resources
        .byResource_urn(toUrn(this.info.id))
        .get()
    );
    return toTelemetryState(res);
  }

  async setTelemetry(signals: SetTelemetryOptions): Promise<TelemetryState> {
    const body: Resource_signals_update_request = {
      region: signals.region ?? this.region,
      ...(signals.metrics === undefined ? {} : { metrics: signals.metrics }),
      ...(signals.logs === undefined ? {} : { logs: signals.logs }),
    };
    const res = await call(() =>
      this.conn.client.v2.insights.resources
        .byResource_urn(toUrn(this.info.id))
        .signals.put(body)
    );
    return toTelemetryState(res);
  }

  assertFeature(name: string): Promise<void> {
    return assertFeatureOn(this.conn, name);
  }

  /* ---------------------------------------------------------------------- */
  /* URLs and access tokens                                                 */
  /* ---------------------------------------------------------------------- */

  async addUrl(opts: AddURLOptions = {}): Promise<MicroVMUrlInfo> {
    const url = await addUrlOn(this.conn, this.info.id, opts);
    this.info = {
      ...this.info,
      urls: [...(this.info.urls ?? []), url],
    };
    return url;
  }

  async removeUrl(urlId: string): Promise<void> {
    await removeUrlOn(this.conn, this.info.id, urlId);
    this.info = {
      ...this.info,
      urls: this.info.urls?.filter((url) => url.id !== urlId),
    };
  }

  createAccessToken(
    name: string,
    expiresInSeconds?: number
  ): Promise<CreateAccessTokenResult> {
    return createAccessTokenOn(
      this.conn,
      this.info.id,
      name,
      expiresInSeconds
    );
  }

  listAccessTokens(): Promise<AccessTokenInfo[]> {
    return listAccessTokensOn(this.conn, this.info.id);
  }

  revokeAccessToken(tokenId: string): Promise<void> {
    return revokeAccessTokenOn(this.conn, this.info.id, tokenId);
  }

  /** Deletes the MicroVM. Alias for {@link delete}. */
  kill(): Promise<void> {
    return this.delete();
  }

  /** `await using vm = await MicroVM.create(...)` deletes it at scope exit. */
  async [Symbol.asyncDispose](): Promise<void> {
    if (this.state !== "terminated") await this.delete();
  }
}

/* -------------------------------------------------------------------------- */
/* Body building                                                             */
/* -------------------------------------------------------------------------- */

function toCreateRequest(options: CreateMicroVMOptions): Microvm_create {
  if (!/^[a-z0-9-]{1,63}$/.test(options.name)) {
    throw new InvalidArgumentError(
      "name must be 1-63 lowercase letters, digits, or hyphens"
    );
  }

  const body: Microvm_create = { name: options.name };

  if ("ociImage" in options.source) {
    body.source = {
      ociRef: options.source.ociImage,
      ...(options.source.registryCredential === undefined
        ? {}
        : {
            additionalData: {
              registry_credential: {
                username: options.source.registryCredential.username,
                password: options.source.registryCredential.password,
              },
            },
          }),
    };
    body.region = options.source.region;
    body.size = {
      cpu: options.source.size.cpu,
      memory: options.source.size.memory,
    };
  } else if ("image" in options.source) {
    validateImageSlug(options.source.image);
    body.source = {
      additionalData: { microvm_image: options.source.image },
    };
    if (options.source.region !== undefined) {
      body.region = options.source.region;
    }
    if (options.source.size !== undefined) {
      body.size = {
        cpu: options.source.size.cpu,
        memory: options.source.size.memory,
      };
    }
  } else {
    body.source = { checkpointId: options.source.checkpointId };
    if (options.source.region !== undefined) {
      body.region = options.source.region;
    }
  }

  if (!("ociImage" in options.source) && options.privileged !== undefined) {
    throw new InvalidArgumentError(
      "privileged is only valid with an ociImage source"
    );
  }
  if (
    !("ociImage" in options.source) &&
    (options.command !== undefined || options.entrypoint !== undefined)
  ) {
    throw new InvalidArgumentError(
      "command and entrypoint are only valid with an ociImage source"
    );
  }
  if (options.networking === "vpc" && options.egress !== undefined) {
    throw new InvalidArgumentError(
      "egress policies are only valid with public networking"
    );
  }
  if (options.networking !== "vpc" && options.vpcUuid !== undefined) {
    throw new InvalidArgumentError('vpcUuid requires networking: "vpc"');
  }

  if (options.idleTimeout !== undefined) {
    body.autoPause = { idleTimeout: options.idleTimeout };
  }
  if (options.autoResume !== undefined) body.autoResume = options.autoResume;
  if (options.httpPort !== undefined) body.httpPort = options.httpPort;
  if (options.httpProtocol !== undefined) {
    body.httpProtocol = options.httpProtocol;
  }
  if (options.ports !== undefined) {
    const ports = validatePorts(options.ports, options.httpPort);
    body.ports = ports;
    if (options.httpPort === undefined) body.httpPort = 8080;
  }
  if (options.env !== undefined) {
    body.environment = { additionalData: options.env };
  }
  if (options.tags !== undefined) body.tags = options.tags;
  if (options.projectId !== undefined) body.projectId = options.projectId;
  if (options.ingress !== undefined) body.ingress = options.ingress;
  if (options.networking !== undefined) body.networking = options.networking;
  if (options.vpcUuid !== undefined) body.vpcUuid = options.vpcUuid;
  if (options.egress !== undefined) {
    body.egressPolicy = toEgressPolicy(options.egress);
  }
  if (options.command !== undefined) body.command = options.command;
  if (options.entrypoint !== undefined) {
    body.entrypoint = options.entrypoint;
  }
  if (options.privileged !== undefined) {
    body.privileged = options.privileged;
  }

  return body;
}

function validatePorts(ports: number[], httpPort?: number): number[] {
  if (ports.length === 0) {
    throw new InvalidArgumentError("ports must not be empty when provided");
  }
  for (const port of ports) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new InvalidArgumentError(`Invalid port: ${port}`);
    }
  }
  const effectiveHttpPort = httpPort ?? 8080;
  const result = ports.includes(effectiveHttpPort)
    ? [...ports]
    : [...ports, effectiveHttpPort];
  if (result.length > 5) {
    throw new InvalidArgumentError(
      "The API accepts at most five ports, including the HTTP port"
    );
  }
  return result;
}

function toEgressPolicy(policy: EgressPolicyInput): Microvm_egress_policy {
  const body: Microvm_egress_policy = {};
  if (policy.defaultAction !== undefined) {
    body.defaultAction = policy.defaultAction;
  }
  if (policy.rules !== undefined) {
    body.rules = policy.rules.map((rule) => ({
      ...(rule.domain === undefined ? {} : { domain: rule.domain }),
      ...(rule.ip === undefined ? {} : { ip: rule.ip }),
    }));
  }
  if (policy.credentials !== undefined) {
    body.credentials = policy.credentials.map((credential) => ({
      host: credential.host,
      ...(credential.pathPrefix === undefined
        ? {}
        : { pathPrefix: credential.pathPrefix }),
      ...(credential.scheme === undefined
        ? {}
        : { scheme: credential.scheme }),
      secret: credential.secret,
    }));
  }
  if (policy.strictTlsInspection !== undefined) {
    body.additionalData = {
      strict_tls_inspection: policy.strictTlsInspection,
    };
  }
  return body;
}

/* -------------------------------------------------------------------------- */
/* Telemetry mapping                                                        */
/* -------------------------------------------------------------------------- */

function toTelemetryState(
  response: Resource_response | undefined
): TelemetryState {
  const resource = response?.resource;
  if (resource === null || resource === undefined) return {};
  return {
    ...(resource.resourceUrn === null || resource.resourceUrn === undefined
      ? {}
      : { resourceUrn: resource.resourceUrn }),
    ...(resource.region === null || resource.region === undefined
      ? {}
      : { region: resource.region }),
    ...(resource.metrics?.enabled === null ||
    resource.metrics?.enabled === undefined
      ? {}
      : { metrics: resource.metrics.enabled }),
    ...(resource.logs?.enabled === null || resource.logs?.enabled === undefined
      ? {}
      : { logs: resource.logs.enabled }),
    ...(resource.traces?.enabled === null ||
    resource.traces?.enabled === undefined
      ? {}
      : { traces: resource.traces.enabled }),
  };
}
