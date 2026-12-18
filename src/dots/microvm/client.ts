import type { ClientOptions } from "./config.js";
import { connect } from "./config.js";
import { MicroVM } from "./microvm.js";
import { assertFeatureOn } from "./exec.js";
import {
  Checkpoint,
  type CheckpointCreateOptions,
  type CheckpointListOptions,
} from "./checkpoints.js";
import { MicroVMImage } from "./images.js";
import type {
  CreateMicroVMOptions,
  GetMicroVMImageOptions,
  ListMicroVMImagesFilter,
  ListMicroVMsFilter,
  MicroVMImageCategory,
  MicroVMImageInfo,
  MicroVMImageList,
  MicroVMOptionsInfo,
} from "./types.js";

/**
 * Binds connection options once. Per-call options win.
 *
 * ```ts
 * const client = new MicroVMClient({ token: process.env.DIGITALOCEAN_ACCESS_TOKEN });
 * const vm = await client.MicroVM.create({ name: "agent-1", source: { ... } });
 * ```
 */
export class MicroVMClient {
  readonly MicroVM: {
    create(opts: CreateMicroVMOptions): Promise<MicroVM>;
    get(id: string, opts?: ClientOptions): Promise<MicroVM>;
    connect(id: string, opts?: ClientOptions): Promise<MicroVM>;
    list(opts?: ListMicroVMsFilter): ReturnType<typeof MicroVM.list>;
    options(): Promise<MicroVMOptionsInfo>;
  };

  readonly Checkpoint: {
    create(
      microvmId: string,
      opts?: CheckpointCreateOptions
    ): Promise<Checkpoint>;
    get(id: string, opts?: ClientOptions): Promise<Checkpoint>;
    list(opts?: CheckpointListOptions): ReturnType<typeof Checkpoint.list>;
    delete(id: string, opts?: ClientOptions): Promise<boolean>;
  };

  readonly Image: {
    categories(opts?: ClientOptions): Promise<MicroVMImageCategory[]>;
    list(filter?: ListMicroVMImagesFilter): Promise<MicroVMImageList>;
    get(
      slug: string,
      opts?: GetMicroVMImageOptions
    ): Promise<MicroVMImageInfo>;
  };

  private optionsCache?: {
    value: MicroVMOptionsInfo;
    expiresAt: number;
  };
  private optionsInFlight?: Promise<MicroVMOptionsInfo>;

  constructor(private readonly opts: ClientOptions = {}) {
    this.MicroVM = {
      create: (o) => MicroVM.create({ ...this.opts, ...o }),
      get: (id, o) => MicroVM.get(id, { ...this.opts, ...o }),
      connect: (id, o) => MicroVM.connect(id, { ...this.opts, ...o }),
      list: (o) => MicroVM.list({ ...this.opts, ...o }),
      options: () => this.getOptions(),
    };
    this.Checkpoint = {
      create: (microvmId, o) =>
        Checkpoint.create(microvmId, { ...this.opts, ...o }),
      get: (id, o) => Checkpoint.get(id, { ...this.opts, ...o }),
      list: (o) => Checkpoint.list({ ...this.opts, ...o }),
      delete: (id, o) => Checkpoint.delete(id, { ...this.opts, ...o }),
    };
    this.Image = {
      categories: (o) => MicroVMImage.categories({ ...this.opts, ...o }),
      list: (f) => MicroVMImage.list({ ...this.opts, ...f }),
      get: (slug, o) => MicroVMImage.get(slug, { ...this.opts, ...o }),
    };
  }

  /** Creates a MicroVM with the client's connection options. */
  create(options: CreateMicroVMOptions): Promise<MicroVM> {
    return MicroVM.create({ ...this.opts, ...options });
  }

  /** Fetches a MicroVM by id. */
  get(id: string, opts: ClientOptions = {}): Promise<MicroVM> {
    return MicroVM.get(id, { ...this.opts, ...opts });
  }

  /** Fetches a MicroVM and resumes it when paused. */
  connect(id: string, opts: ClientOptions = {}): Promise<MicroVM> {
    return MicroVM.connect(id, { ...this.opts, ...opts });
  }

  /** Lists the team's MicroVMs. */
  list(opts: ListMicroVMsFilter = {}): ReturnType<typeof MicroVM.list> {
    return MicroVM.list({ ...this.opts, ...opts });
  }

  /** Lists the managed MicroVM image categories. */
  listImageCategories(
    opts: ClientOptions = {}
  ): Promise<MicroVMImageCategory[]> {
    return MicroVMImage.categories({ ...this.opts, ...opts });
  }

  /** Lists the newest published version of each managed MicroVM image. */
  listImages(
    filter: ListMicroVMImagesFilter = {}
  ): Promise<MicroVMImageList> {
    return MicroVMImage.list({ ...this.opts, ...filter });
  }

  /** Reads one managed MicroVM image, including pinable versions. */
  getImage(
    slug: string,
    opts: GetMicroVMImageOptions = {}
  ): Promise<MicroVMImageInfo> {
    return MicroVMImage.get(slug, { ...this.opts, ...opts });
  }

  /**
   * Returns MicroVM options: sizes, pricing, limits, and feature flags.
   * Cached for five minutes; pass `true` to force a refresh.
   */
  async getOptions(force = false): Promise<MicroVMOptionsInfo> {
    const ttl = 300_000;
    if (
      !force &&
      this.optionsCache !== undefined &&
      Date.now() < this.optionsCache.expiresAt
    ) {
      return this.optionsCache.value;
    }
    if (!force && this.optionsInFlight !== undefined) {
      return this.optionsInFlight;
    }

    const request = MicroVM.optionsWith(connect(this.opts))
      .then((value) => {
        this.optionsCache = { value, expiresAt: Date.now() + ttl };
        return value;
      })
      .finally(() => {
        this.optionsInFlight = undefined;
      });

    this.optionsInFlight = request;
    return request;
  }

  options(force = false): Promise<MicroVMOptionsInfo> {
    return this.getOptions(force);
  }

  /** Throws when a team-level feature flag is off. */
  assertFeature(name: string): Promise<void> {
    return assertFeatureOn(connect(this.opts), name);
  }
}
