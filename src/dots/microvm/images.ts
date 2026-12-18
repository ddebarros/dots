/**
 * The read-only MicroVM image catalog:
 * `/v2/microvms/microvm_image_categories` and `/v2/microvms/microvm_images`.
 *
 * These paths are newer than the bundled generated client, so they use the
 * shared authenticated raw GET in `config.ts`. They still go through the same
 * gateway guard and typed errors as the generated client.
 */
import {
  connect,
  requestJson,
  type ClientOptions,
  type Connection,
} from "./config.js";
import { call, MicroVMError } from "./errors.js";
import type {
  GetMicroVMImageOptions,
  ListMicroVMImagesFilter,
  MicroVMEgressPolicyInfo,
  MicroVMImageInfo,
  MicroVMImageCategory,
  MicroVMImageCreate,
  MicroVMImageDetails,
  MicroVMImageList,
  MicroVMImageVersion,
  MicroVMSizeInfo,
} from "./types.js";
import { validateImageSlug } from "./utils.js";

/** Lists the fixed image categories. */
export async function listImageCategoriesOn(
  conn: Connection
): Promise<MicroVMImageCategory[]> {
  const res = await call(() =>
    requestJson<{ categories?: RawMicroVMImageCategory[] }>(
      conn,
      "/v2/microvms/microvm_image_categories"
    )
  );
  return (res.categories ?? []).map(toImageCategory);
}

/** Lists the newest published version of each image. */
export async function listImagesOn(
  conn: Connection,
  filter: ListMicroVMImagesFilter
): Promise<MicroVMImageList> {
  const res = await call(() =>
    requestJson<{
      microvm_images?: RawMicroVMImage[];
      links?: { pages?: Record<string, string> };
      meta?: { page?: number; per_page?: number; total?: number };
    }>(conn, "/v2/microvms/microvm_images", {
      category: filter.category,
      arch: filter.arch,
      page: filter.page,
      per_page: filter.perPage,
    })
  );
  return {
    microvmImages: (res.microvm_images ?? []).map(toImage),
    ...(res.links === undefined ? {} : { links: res.links }),
    ...(res.meta === undefined ? {} : { meta: res.meta }),
  };
}

/** Reads one image, including the versions that can be pinned. */
export async function getImageOn(
  conn: Connection,
  slug: string,
  opts: GetMicroVMImageOptions
): Promise<MicroVMImageInfo> {
  validateImageSlug(slug);
  const res = await call(() =>
    requestJson<{ microvm_image?: RawMicroVMImage }>(
      conn,
      `/v2/microvms/microvm_images/${encodeURIComponent(slug)}`,
      { arch: opts.arch }
    )
  );
  if (res.microvm_image === undefined) {
    throw new MicroVMError("Image response was empty", {
      code: "INVALID_RESPONSE",
    });
  }
  return toImage(res.microvm_image);
}

/** The managed MicroVM image catalog. */
export class MicroVMImage {
  /** Lists the image categories. */
  static categories(
    opts: ClientOptions = {}
  ): Promise<MicroVMImageCategory[]> {
    return listImageCategoriesOn(connect(opts));
  }

  /** Lists the newest published version of each image. */
  static list(
    filter: ListMicroVMImagesFilter = {}
  ): Promise<MicroVMImageList> {
    return listImagesOn(connect(filter), filter);
  }

  /** Reads one image, including its pinable versions. */
  static get(
    slug: string,
    opts: GetMicroVMImageOptions = {}
  ): Promise<MicroVMImageInfo> {
    return getImageOn(connect(opts), slug, opts);
  }
}

/* -------------------------------------------------------------------------- */
/* Raw response mapping                                                      */
/* -------------------------------------------------------------------------- */

interface RawMicroVMImageCategory {
  slug?: string;
  name?: string;
  description?: string;
}

interface RawMicroVMImageVersion {
  version?: string;
  published_at?: string;
  changelog?: Record<string, unknown>;
}

interface RawMicroVMImagePort {
  port?: number;
  protocol?: string;
  description?: string;
}

interface RawMicroVMImageEnvVar {
  name?: string;
  description?: string;
}

interface RawMicroVMImageUpstream {
  project?: string;
  url?: string;
  license?: string;
}

interface RawMicroVMImageDetails {
  name?: string;
  tagline?: string;
  description?: string;
  category?: string;
  upstream?: RawMicroVMImageUpstream;
  ports?: RawMicroVMImagePort[];
  default_command?: string;
  env?: RawMicroVMImageEnvVar[];
  docs_url?: string;
  icon_url?: string;
}

interface RawMicroVMImageDefaults {
  size?: MicroVMSizeInfo;
  http_port?: number;
  http_protocol?: "http" | "http2";
  ports?: number[];
  egress_policy?: MicroVMEgressPolicyInfo;
}

interface RawMicroVMImageRequirements {
  min_size?: MicroVMSizeInfo;
  regions?: string[];
  required_env?: Array<{ name?: string }>;
  privileged?: boolean;
}

interface RawMicroVMImage {
  slug?: string;
  arch?: string;
  version?: string;
  published_at?: string;
  versions?: RawMicroVMImageVersion[];
  details?: RawMicroVMImageDetails;
  create?: {
    defaults?: RawMicroVMImageDefaults;
    requirements?: RawMicroVMImageRequirements;
  };
}

function toImageCategory(raw: RawMicroVMImageCategory): MicroVMImageCategory {
  return {
    slug: raw.slug ?? "",
    name: raw.name ?? "",
    description: raw.description ?? "",
  };
}

function toImageVersion(raw: RawMicroVMImageVersion): MicroVMImageVersion {
  const publishedAt = optionalDate(raw.published_at);
  return {
    version: raw.version ?? "",
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(raw.changelog === undefined ? {} : { changelog: raw.changelog }),
  };
}

function toImageDetails(
  raw: RawMicroVMImageDetails | undefined
): MicroVMImageDetails {
  const details = raw ?? {};
  return {
    name: details.name ?? "",
    category: details.category ?? "",
    ...(details.tagline === undefined ? {} : { tagline: details.tagline }),
    ...(details.description === undefined
      ? {}
      : { description: details.description }),
    ...(details.upstream === undefined
      ? {}
      : { upstream: toImageUpstream(details.upstream) }),
    ...(details.ports === undefined
      ? {}
      : { ports: details.ports.map(toImagePort) }),
    ...(details.default_command === undefined
      ? {}
      : { defaultCommand: details.default_command }),
    ...(details.env === undefined ? {} : { env: details.env.map(toImageEnv) }),
    ...(details.docs_url === undefined ? {} : { docsUrl: details.docs_url }),
    ...(details.icon_url === undefined ? {} : { iconUrl: details.icon_url }),
  };
}

function toImageUpstream(
  raw: RawMicroVMImageUpstream
): { project?: string; url?: string; license?: string } {
  return {
    ...(raw.project === undefined ? {} : { project: raw.project }),
    ...(raw.url === undefined ? {} : { url: raw.url }),
    ...(raw.license === undefined ? {} : { license: raw.license }),
  };
}

function toImagePort(raw: RawMicroVMImagePort): {
  port: number;
  protocol: string;
  description?: string;
} {
  return {
    port: raw.port ?? 0,
    protocol: raw.protocol ?? "",
    ...(raw.description === undefined
      ? {}
      : { description: raw.description }),
  };
}

function toImageEnv(raw: RawMicroVMImageEnvVar): {
  name: string;
  description?: string;
} {
  return {
    name: raw.name ?? "",
    ...(raw.description === undefined
      ? {}
      : { description: raw.description }),
  };
}

function toImageCreate(
  raw: RawMicroVMImage["create"] | undefined
): MicroVMImageCreate {
  const defaults = raw?.defaults ?? {};
  const requirements = raw?.requirements ?? {};
  return {
    defaults: {
      size: defaults.size ?? { cpu: 0, memory: 0 },
      ...(defaults.http_port === undefined
        ? {}
        : { httpPort: defaults.http_port }),
      ...(defaults.http_protocol === undefined
        ? {}
        : { httpProtocol: defaults.http_protocol }),
      ...(defaults.ports === undefined ? {} : { ports: defaults.ports }),
      ...(defaults.egress_policy === undefined
        ? {}
        : { egressPolicy: defaults.egress_policy }),
    },
    requirements: {
      minSize: requirements.min_size ?? { cpu: 0, memory: 0 },
      regions: requirements.regions ?? [],
      requiredEnv: (requirements.required_env ?? []).map((entry) => ({
        name: entry.name ?? "",
      })),
      privileged: requirements.privileged ?? false,
    },
  };
}

function toImage(raw: RawMicroVMImage): MicroVMImageInfo {
  const publishedAt = optionalDate(raw.published_at);
  return {
    slug: raw.slug ?? "",
    arch: raw.arch ?? "",
    version: raw.version ?? "",
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(raw.versions === undefined
      ? {}
      : { versions: raw.versions.map(toImageVersion) }),
    details: toImageDetails(raw.details),
    create: toImageCreate(raw.create),
  };
}

function optionalDate(value: unknown): Date | undefined {
  if (typeof value !== "string" || value.length === 0) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
