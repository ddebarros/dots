import type { Readable } from "node:stream";
import type {
  Microvm,
  Microvm_base,
  Microvm_base_state,
  Microvm_egress_policy,
  Microvm_options,
  Microvm_options_account_limits,
  Microvm_options_features,
  Microvm_options_resource_pricing,
  Microvm_options_sizes,
  Microvm_size,
  Microvm_source,
  Microvm_url,
  Microvm_url_status,
} from "../models/index.js";
import type { ClientOptions } from "./config.js";
import { MicroVMError } from "./errors.js";

/**
 * Public types for the DigitalOcean MicroVM API and the thin SDK surface.
 *
 * The API resource records are mapped into the hand-written `*Info` shapes
 * below. Generated models are an implementation detail of the transport.
 */

/* -------------------------------------------------------------------------- */
/* Public records                                                            */
/* -------------------------------------------------------------------------- */

export type MicroVMState = Microvm_base_state;
export type MicroVMURLStatus = Microvm_url_status;

export interface MicroVMSizeInfo {
  cpu: number;
  /** MiB. */
  memory: number;
  /** GiB. */
  disk?: number;
}

export interface MicroVMSourceInfo {
  /** The managed MicroVM image slug, when created from the image catalog. */
  image?: string;
  /** The public OCI image reference, when created from an OCI image. */
  ociImage?: string;
  /** The checkpoint id, when created from a checkpoint. */
  checkpointId?: string;
}

export interface MicroVMUrlInfo {
  id?: string;
  hostname: string;
  port: number;
  /** True for the endpoint of the HTTP port. */
  isDefault: boolean;
  status: MicroVMURLStatus;
}

export interface MicroVMEgressPolicyInfo {
  defaultAction?: "deny" | "allow";
  rules?: Array<{ domain?: string; ip?: string }>;
  /** Credentials are metadata only; the secret is never returned. */
  credentials?: Array<{
    host: string;
    pathPrefix?: string;
    scheme?: "bearer" | "raw";
  }>;
}

/** A MicroVM record as the API last returned it. */
export interface MicroVMInfo {
  id: string;
  name: string;
  region: string;
  state: MicroVMState;
  size?: MicroVMSizeInfo;
  tags?: string[];
  createdAt?: Date;
  autoResume?: boolean;
  autoPause?: { enabled?: boolean; idleTimeout?: string };
  privileged?: boolean;
  httpProtocol?: "http" | "http2";
  ports?: number[];
  source?: MicroVMSourceInfo;
  urls?: MicroVMUrlInfo[];
  networking?: "public" | "vpc";
  egressPolicy?: MicroVMEgressPolicyInfo;
  failureReason?: string;
  projectId?: string;
}

export interface MicroVMFeature {
  name: string;
  enabled: boolean;
}

export interface MicroVMAccountLimitsInfo {
  maxDiskBytes?: number;
  maxIdleTimeoutSeconds?: number;
  maxMemoryBytes?: number;
  maxTotalCount?: number;
}

export interface MicroVMResourcePricingInfo {
  pricePerGibBandwidth?: number;
  pricePerGibMemoryHour?: number;
  pricePerGibStorageMonth?: number;
  pricePerVcpuHour?: number;
}

export interface MicroVMOptionsSizeInfo {
  cpu: number;
  memory: number;
  disk?: number;
  available?: boolean;
  regions?: string[];
  pricing?: { pricePerHour?: number; pricePerMonth?: number };
}

/** Team limits, sizes, prices, and feature flags. */
export interface MicroVMOptionsInfo {
  defaultRegion?: string;
  sizes: MicroVMOptionsSizeInfo[];
  features: MicroVMFeature[];
  accountLimits?: MicroVMAccountLimitsInfo;
  resourcePricing?: MicroVMResourcePricingInfo;
}

/* -------------------------------------------------------------------------- */
/* Mapping                                                                   */
/* -------------------------------------------------------------------------- */

export function toMicroVMInfo(
  microvm: Microvm | Microvm_base | null | undefined
): MicroVMInfo {
  if (!microvm?.id) {
    throw new MicroVMError(
      "the API response did not include a MicroVM",
      { code: "INVALID_RESPONSE" }
    );
  }
  const autoPause = microvm.autoPause;
  const tags = "tags" in microvm ? microvm.tags : undefined;
  return {
    id: microvm.id,
    name: microvm.name ?? "",
    region: microvm.region ?? "",
    state: microvm.state ?? "unknown",
    ...(microvm.size === undefined || microvm.size === null
      ? {}
      : { size: toSizeInfo(microvm.size) }),
    ...(tags === undefined || tags === null ? {} : { tags: [...tags] }),
    ...(microvm.createdAt === undefined || microvm.createdAt === null
      ? {}
      : { createdAt: microvm.createdAt }),
    ...(microvm.autoResume === undefined || microvm.autoResume === null
      ? {}
      : { autoResume: microvm.autoResume }),
    ...(autoPause === undefined || autoPause === null
      ? {}
      : {
          autoPause: {
            ...(autoPause.enabled === undefined || autoPause.enabled === null
              ? {}
              : { enabled: autoPause.enabled }),
            ...(autoPause.idleTimeout === undefined ||
            autoPause.idleTimeout === null
              ? {}
              : { idleTimeout: autoPause.idleTimeout }),
          },
        }),
    ...(microvm.httpProtocol === undefined ||
    microvm.httpProtocol === null
      ? {}
      : { httpProtocol: microvm.httpProtocol }),
    ...(microvm.privileged === undefined || microvm.privileged === null
      ? {}
      : { privileged: microvm.privileged }),
    ...(microvm.ports === undefined || microvm.ports === null
      ? {}
      : { ports: [...microvm.ports] }),
    ...(microvm.source === undefined || microvm.source === null
      ? {}
      : { source: toSourceInfo(microvm.source) }),
    ...(microvm.urls === undefined || microvm.urls === null
      ? {}
      : { urls: microvm.urls.map(toMicroVMUrlInfo) }),
    ...(microvm.networking === undefined || microvm.networking === null
      ? {}
      : { networking: microvm.networking }),
    ...(microvm.egressPolicy === undefined || microvm.egressPolicy === null
      ? {}
      : { egressPolicy: toEgressPolicyInfo(microvm.egressPolicy) }),
    ...(microvm.failureReason === undefined ||
    microvm.failureReason === null
      ? {}
      : { failureReason: microvm.failureReason }),
    ...("projectId" in microvm &&
    microvm.projectId !== undefined &&
    microvm.projectId !== null
      ? { projectId: microvm.projectId }
      : {}),
  };
}

export function toSizeInfo(
  size: Microvm_size | null | undefined
): MicroVMSizeInfo {
  return {
    cpu: size?.cpu ?? 0,
    memory: size?.memory ?? 0,
    ...(size?.disk === undefined || size.disk === null
      ? {}
      : { disk: size.disk }),
  };
}

function toSourceInfo(source: Microvm_source): MicroVMSourceInfo {
  const image = source.additionalData?.microvm_image;
  return {
    ...(typeof image === "string" ? { image } : {}),
    ...(source.ociRef === undefined || source.ociRef === null
      ? {}
      : { ociImage: source.ociRef }),
    ...(source.checkpointId === undefined || source.checkpointId === null
      ? {}
      : { checkpointId: source.checkpointId }),
  };
}

export function toMicroVMUrlInfo(
  url: Microvm_url | null | undefined
): MicroVMUrlInfo {
  return {
    ...(url?.id === undefined || url.id === null ? {} : { id: url.id }),
    hostname: url?.hostname ?? "",
    port: url?.port ?? 0,
    isDefault: url?.defaultEscaped === true,
    status: url?.status ?? "PENDING",
  };
}

function toEgressPolicyInfo(
  policy: Microvm_egress_policy
): MicroVMEgressPolicyInfo {
  return {
    ...(policy.defaultAction === undefined ||
    policy.defaultAction === null
      ? {}
      : { defaultAction: policy.defaultAction }),
    ...(policy.rules === undefined || policy.rules === null
      ? {}
      : {
          rules: policy.rules.map((rule) => ({
            ...(rule.domain === undefined || rule.domain === null
              ? {}
              : { domain: rule.domain }),
            ...(rule.ip === undefined || rule.ip === null
              ? {}
              : { ip: rule.ip }),
          })),
        }),
    ...(policy.credentials === undefined || policy.credentials === null
      ? {}
      : {
          credentials: policy.credentials.map((credential) => ({
            host: credential.host ?? "",
            ...(credential.pathPrefix === undefined ||
            credential.pathPrefix === null
              ? {}
              : { pathPrefix: credential.pathPrefix }),
            ...(credential.scheme === undefined || credential.scheme === null
              ? {}
              : { scheme: credential.scheme }),
          })),
        }),
  };
}

export function toMicroVMOptionsInfo(
  options: Microvm_options
): MicroVMOptionsInfo {
  return {
    ...(options.defaultRegion === undefined ||
    options.defaultRegion === null
      ? {}
      : { defaultRegion: options.defaultRegion }),
    sizes: (options.sizes ?? []).map(toOptionsSizeInfo),
    features: (options.features ?? []).map(toFeatureInfo),
    ...(options.accountLimits === undefined ||
    options.accountLimits === null
      ? {}
      : { accountLimits: toAccountLimitsInfo(options.accountLimits) }),
    ...(options.resourcePricing === undefined ||
    options.resourcePricing === null
      ? {}
      : { resourcePricing: toResourcePricingInfo(options.resourcePricing) }),
  };
}

function toOptionsSizeInfo(
  size: Microvm_options_sizes
): MicroVMOptionsSizeInfo {
  return {
    cpu: size.cpu ?? 0,
    memory: size.memory ?? 0,
    ...(size.disk === undefined || size.disk === null
      ? {}
      : { disk: size.disk }),
    ...(size.available === undefined || size.available === null
      ? {}
      : { available: size.available }),
    ...(size.regions === undefined || size.regions === null
      ? {}
      : { regions: [...size.regions] }),
    ...(size.pricing === undefined || size.pricing === null
      ? {}
      : {
          pricing: {
            ...(size.pricing.pricePerHour === undefined ||
            size.pricing.pricePerHour === null
              ? {}
              : { pricePerHour: size.pricing.pricePerHour }),
            ...(size.pricing.pricePerMonth === undefined ||
            size.pricing.pricePerMonth === null
              ? {}
              : { pricePerMonth: size.pricing.pricePerMonth }),
          },
        }),
  };
}

function toFeatureInfo(
  feature: Microvm_options_features
): MicroVMFeature {
  return {
    name: feature.name ?? "",
    enabled: feature.enabled === true,
  };
}

function toAccountLimitsInfo(
  limits: Microvm_options_account_limits
): MicroVMAccountLimitsInfo {
  return {
    ...(limits.maxDiskBytes === undefined || limits.maxDiskBytes === null
      ? {}
      : { maxDiskBytes: limits.maxDiskBytes }),
    ...(limits.maxIdleTimeoutSeconds === undefined ||
    limits.maxIdleTimeoutSeconds === null
      ? {}
      : { maxIdleTimeoutSeconds: limits.maxIdleTimeoutSeconds }),
    ...(limits.maxMemoryBytes === undefined ||
    limits.maxMemoryBytes === null
      ? {}
      : { maxMemoryBytes: limits.maxMemoryBytes }),
    ...(limits.maxTotalCount === undefined || limits.maxTotalCount === null
      ? {}
      : { maxTotalCount: limits.maxTotalCount }),
  };
}

function toResourcePricingInfo(
  pricing: Microvm_options_resource_pricing
): MicroVMResourcePricingInfo {
  return {
    ...(pricing.pricePerGibBandwidth === undefined ||
    pricing.pricePerGibBandwidth === null
      ? {}
      : { pricePerGibBandwidth: pricing.pricePerGibBandwidth }),
    ...(pricing.pricePerGibMemoryHour === undefined ||
    pricing.pricePerGibMemoryHour === null
      ? {}
      : { pricePerGibMemoryHour: pricing.pricePerGibMemoryHour }),
    ...(pricing.pricePerGibStorageMonth === undefined ||
    pricing.pricePerGibStorageMonth === null
      ? {}
      : { pricePerGibStorageMonth: pricing.pricePerGibStorageMonth }),
    ...(pricing.pricePerVcpuHour === undefined ||
    pricing.pricePerVcpuHour === null
      ? {}
      : { pricePerVcpuHour: pricing.pricePerVcpuHour }),
  };
}

/* -------------------------------------------------------------------------- */
/* Create / update                                                           */
/* -------------------------------------------------------------------------- */

export interface RegistryCredential {
  username: string;
  password: string;
}

export type MicroVMSourceInput =
  | {
      /** A managed MicroVM image slug from the image catalog. */
      image: string;
      /** Optional; the image's catalog defaults and requirements apply. */
      region?: string;
      size?: MicroVMSizeInput;
    }
  | {
      /** A public OCI image reference. */
      ociImage: string;
      region: string;
      size: MicroVMSizeInput;
      registryCredential?: RegistryCredential;
    }
  | {
      checkpointId: string;
      region?: string;
      size?: never;
    };

export interface MicroVMSizeInput {
  cpu: number;
  /** MiB. */
  memory: number;
}

export interface EgressPolicyInput {
  defaultAction?: "deny" | "allow";
  rules?: Array<{ domain?: string; ip?: string }>;
  credentials?: Array<{
    host: string;
    pathPrefix?: string;
    scheme?: "bearer" | "raw";
    secret: string;
  }>;
  strictTlsInspection?: boolean;
}

export interface CreateMicroVMOptions extends ClientOptions {
  name: string;
  source: MicroVMSourceInput;
  /** Auto-pause idle timeout, e.g. "30s", "5m", "1h". Defaults to 5m server-side. */
  idleTimeout?: string;
  autoResume?: boolean;
  /** Guest HTTP port. Defaults to 8080 server-side. */
  httpPort?: number;
  httpProtocol?: "http" | "http2";
  /** Up to five guest ports; the HTTP port is added automatically. */
  ports?: number[];
  env?: Record<string, string>;
  tags?: string[];
  projectId?: string;
  ingress?: boolean;
  networking?: "public" | "vpc";
  vpcUuid?: string;
  egress?: EgressPolicyInput;
  command?: string[];
  entrypoint?: string[];
  /**
   * Run the workload under the privileged profile, which images that run
   * their own container engine need. Only valid with an `ociImage` source.
   * Omit to use the team default.
   */
  privileged?: boolean;
  /** Wait for state "running" before resolving. Default true. */
  waitUntilRunning?: boolean;
  /** Wait for the default URL to be ACTIVE. Default true when ingress is enabled. */
  waitUntilEndpoint?: boolean;
  /** Deadline for the create waiters. Defaults to 120s. */
  timeoutMs?: number;
}

export interface UpdateMicroVMOptions {
  name?: string;
  tags?: string[];
  idleTimeout?: string;
}

export interface WaitOptions {
  /** Defaults to 120s. */
  timeoutMs?: number;
  /** Defaults to 1s. */
  pollIntervalMs?: number;
}

export interface MicroVMListOptions extends ClientOptions {
  region?: string;
  name?: string;
  tag?: string;
  /** 1-based page number. Defaults to 1. */
  page?: number;
  /** Page size. */
  perPage?: number;
}

export type ListMicroVMsFilter = MicroVMListOptions;

/* -------------------------------------------------------------------------- */
/* Exec                                                                      */
/* -------------------------------------------------------------------------- */

export interface ExecOptions {
  cwd?: string;
  /** The API caps a command at 60 seconds. */
  timeoutMs?: number;
  encoding?: "utf-8" | "base64";
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  encoding: "utf-8" | "base64";
  truncated: boolean;
}

/* -------------------------------------------------------------------------- */
/* Files                                                                     */
/* -------------------------------------------------------------------------- */

export type FileBody =
  | string
  | Uint8Array
  | Readable
  | ReadableStream<Uint8Array>;

export interface FileWriteOptions {
  /** Octal permission bits, "0001" to "0777". */
  mode?: string;
  uid?: number;
  gid?: number;
  /** Hex SHA-256 the API verifies before replacing the target. */
  sha256?: string;
  /**
   * Required for streaming bodies: the API rejects chunked transfers and
   * requires Content-Length. Ignored for strings and Uint8Array.
   */
  contentLength?: number;
}

export interface FileInfo {
  path: string;
  mode?: string;
  uid?: number;
  gid?: number;
  sha256: string;
  sizeBytes: number;
}

/* -------------------------------------------------------------------------- */
/* Checkpoints                                                               */
/* -------------------------------------------------------------------------- */

export interface CreateCheckpointOptions {
  name?: string;
  /** Wait for CHECKPOINT_AVAILABLE before resolving. Default true. */
  waitUntilAvailable?: boolean;
  timeoutMs?: number;
}

/* -------------------------------------------------------------------------- */
/* URLs and access tokens                                                    */
/* -------------------------------------------------------------------------- */

export interface AddURLOptions {
  /** Must be one of the MicroVM's declared ports. Defaults to the HTTP port. */
  port?: number;
}

/* -------------------------------------------------------------------------- */
/* Metrics (public Insights PromQL API)                                      */
/* -------------------------------------------------------------------------- */

export interface PromSample {
  /** Unix seconds. */
  timestamp: number;
  value: number;
}

export interface PromSeries {
  metric: Record<string, string>;
  values: Array<[number, string]>;
}

export interface PromMatrix {
  resultType: "matrix";
  result: PromSeries[];
}

export type MetricKey =
  | "cpu"
  | "memory"
  | "storage"
  | "network"
  | "state"
  | "active"
  | "coldStart"
  | "warmStart"
  | "pause"
  | "timeToPause"
  | "starts"
  | "pauses";

export type MetricMatrices = Partial<Record<MetricKey, PromMatrix>>;

export interface MetricsOptions {
  start: Date | string | number;
  end: Date | string | number;
  /** Prometheus duration, e.g. "30s", "1m", "5m". Default "1m". */
  step?: string;
  /** Include the raw series. Default true. */
  series?: boolean;
}

export interface MetricsSummary {
  cpuPct: { avg?: number; max?: number };
  memoryBytes: { peak?: number; limit?: number };
  storageBytes: { peak?: number; limit?: number };
  networkBps: { receive?: number; transmit?: number };
  activeSeconds?: number;
  pausedSeconds?: number;
  lifecycle: {
    coldStartP50Seconds?: number;
    warmStartP50Seconds?: number;
    pauseP50Seconds?: number;
    timeToPauseP50Seconds?: number;
    starts?: number;
    pauses?: number;
  };
}

export interface MicroVMMetrics {
  id: string;
  region: string;
  window: { start: number; end: number; step: string };
  size?: { cpu: number; memoryBytes: number; diskBytes?: number };
  summary: MetricsSummary;
  series?: Record<string, PromSeries[]>;
}

/* -------------------------------------------------------------------------- */
/* Logs (public Insights log search)                                         */
/* -------------------------------------------------------------------------- */

export interface LogsOptions {
  start: Date | string | number;
  end: Date | string | number;
  /** Default 100, clamped by the API at 1000. */
  limit?: number;
  /** Optional substring search across the log body, service name, and URN. */
  text?: string;
}

export interface LogEntry {
  timestamp?: string;
  body?: unknown;
  attributes?: Record<string, unknown>;
  resource_urn?: string;
  [key: string]: unknown;
}

/* -------------------------------------------------------------------------- */
/* Telemetry signals (traces intentionally omitted)                          */
/* -------------------------------------------------------------------------- */

export interface TelemetryState {
  resourceUrn?: string;
  region?: string;
  metrics?: boolean;
  logs?: boolean;
  traces?: boolean;
}

export interface SetTelemetryOptions {
  metrics?: boolean;
  logs?: boolean;
  /** Only needed on first enablement; later updates may omit it. */
  region?: string;
}

/* -------------------------------------------------------------------------- */
/* Images (read-only catalog)                                                */
/* -------------------------------------------------------------------------- */

export interface MicroVMImageCategory {
  slug: string;
  name: string;
  description: string;
}

export interface MicroVMImageUpstream {
  project?: string;
  url?: string;
  license?: string;
}

export interface MicroVMImagePort {
  port: number;
  protocol: string;
  description?: string;
}

export interface MicroVMImageEnvVar {
  name: string;
  description?: string;
}

/** Display information about an image. */
export interface MicroVMImageDetails {
  name: string;
  tagline?: string;
  description?: string;
  category: string;
  upstream?: MicroVMImageUpstream;
  ports?: MicroVMImagePort[];
  defaultCommand?: string;
  env?: MicroVMImageEnvVar[];
  docsUrl?: string;
  iconUrl?: string;
}

/**
 * The values a create uses when the request leaves the field out. Each key is
 * a key of the create request, so it can be merged into one.
 */
export interface MicroVMImageCreateDefaults {
  size: MicroVMSizeInfo;
  httpPort?: number;
  httpProtocol?: "http" | "http2";
  ports?: number[];
  egressPolicy?: MicroVMEgressPolicyInfo;
}

/** The rules a create from this image must meet. */
export interface MicroVMImageCreateRequirements {
  minSize: MicroVMSizeInfo;
  /** The regions where a create can run. Never empty. */
  regions: string[];
  requiredEnv: Array<{ name: string }>;
  privileged: boolean;
}

export interface MicroVMImageCreate {
  defaults: MicroVMImageCreateDefaults;
  requirements: MicroVMImageCreateRequirements;
}

export interface MicroVMImageVersion {
  version: string;
  publishedAt?: Date;
  changelog?: Record<string, unknown>;
}

/**
 * An image that DigitalOcean builds and maintains. `version` is the newest
 * published version; `versions` is present only on a single-image response.
 */
export interface MicroVMImageInfo {
  slug: string;
  arch: string;
  version: string;
  publishedAt?: Date;
  versions?: MicroVMImageVersion[];
  details: MicroVMImageDetails;
  create: MicroVMImageCreate;
}

export interface ListMicroVMImagesFilter extends ClientOptions {
  category?: string;
  /** Only `x86_64` is available today. */
  arch?: string;
  page?: number;
  perPage?: number;
}

export interface MicroVMImageList {
  microvmImages: MicroVMImageInfo[];
  links?: { pages?: Record<string, string> };
  meta?: { page?: number; per_page?: number; total?: number };
}

export interface GetMicroVMImageOptions extends ClientOptions {
  /** Only `x86_64` is available today. */
  arch?: string;
}
