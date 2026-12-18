/**
 * MicroVM checkpoints: `/v2/microvms/{microvm_id}/checkpoints` and
 * `/v2/microvms/checkpoints`.
 *
 * A checkpoint captures memory and disk. It is created asynchronously: create
 * returns at once, so wait until it is available before restoring from it.
 */
import type {
  Checkpoint2,
  Checkpoint2_status,
} from "../models/index.js";
import {
  connect,
  rejectUnknownOptions,
  type ClientOptions,
  type Connection,
} from "./config.js";
import {
  call,
  MicroVMCheckpointFailedError,
  MicroVMError,
  MicroVMNotFoundError,
  MicroVMTimeoutError,
  required,
} from "./errors.js";
import { Pages, nextPageToken } from "./pages.js";
import {
  toSizeInfo,
  type CreateCheckpointOptions,
  type MicroVMSizeInfo,
  type WaitOptions,
} from "./types.js";

export type CheckpointState = Checkpoint2_status;

/** A checkpoint record as the API last returned it. */
export interface CheckpointInfo {
  id: string;
  name?: string;
  status: CheckpointState;
  microvmId?: string;
  microvmName?: string;
  region?: string;
  size?: MicroVMSizeInfo;
  memoryBytes?: number;
  diskBytes?: number;
  createdAt?: Date;
  failureReason?: string;
}

export interface CheckpointCreateOptions
  extends ClientOptions,
    CreateCheckpointOptions {}

export interface CheckpointListOptions extends ClientOptions {
  /** Only list the checkpoints of this MicroVM. */
  microvmId?: string;
  /** 1-based page number. Defaults to 1. */
  page?: number;
  /** Page size. */
  perPage?: number;
}

const CREATE_KEYS = ["name", "waitUntilAvailable", "timeoutMs"];
const LIST_KEYS = ["microvmId", "page", "perPage"];

export function toCheckpointInfo(
  checkpoint: Checkpoint2 | null | undefined
): CheckpointInfo {
  if (!checkpoint?.id) {
    throw new MicroVMError(
      "the API response did not include a checkpoint id",
      { code: "INVALID_RESPONSE" }
    );
  }
  return {
    id: checkpoint.id,
    status: checkpoint.status ?? "CHECKPOINT_CREATING",
    ...(checkpoint.name === undefined || checkpoint.name === null
      ? {}
      : { name: checkpoint.name }),
    ...(checkpoint.microvmId === undefined || checkpoint.microvmId === null
      ? {}
      : { microvmId: checkpoint.microvmId }),
    ...(checkpoint.microvmName === undefined ||
    checkpoint.microvmName === null
      ? {}
      : { microvmName: checkpoint.microvmName }),
    ...(checkpoint.region === undefined || checkpoint.region === null
      ? {}
      : { region: checkpoint.region }),
    ...(checkpoint.size === undefined || checkpoint.size === null
      ? {}
      : { size: toSizeInfo(checkpoint.size) }),
    ...(checkpoint.memoryBytes === undefined ||
    checkpoint.memoryBytes === null
      ? {}
      : { memoryBytes: checkpoint.memoryBytes }),
    ...(checkpoint.diskBytes === undefined || checkpoint.diskBytes === null
      ? {}
      : { diskBytes: checkpoint.diskBytes }),
    ...(checkpoint.createdAt === undefined || checkpoint.createdAt === null
      ? {}
      : { createdAt: checkpoint.createdAt }),
    ...(checkpoint.failureReason === undefined ||
    checkpoint.failureReason === null
      ? {}
      : { failureReason: checkpoint.failureReason }),
  };
}

/** Starts a checkpoint on an open connection. @internal */
export async function createCheckpoint(
  conn: Connection,
  microvmId: string,
  opts: CreateCheckpointOptions,
  where: string
): Promise<Checkpoint> {
  rejectUnknownOptions(opts, CREATE_KEYS, where);
  if (!microvmId?.trim()) {
    throw new MicroVMError(`${where}: \`microvmId\` is required`, {
      code: "INVALID_ARGUMENT",
    });
  }
  if (opts.name !== undefined && !opts.name.trim()) {
    throw new MicroVMError(`${where}: \`name\` must not be empty`, {
      code: "INVALID_ARGUMENT",
    });
  }
  const res = await call(() =>
    conn.client.v2.microvms.byMicrovm_id(microvmId).checkpoints.post(
      opts.name === undefined ? {} : { name: opts.name }
    )
  );
  const checkpoint = new Checkpoint(
    conn,
    toCheckpointInfo(required(res?.checkpoint, "the checkpoint"))
  );
  if (opts.waitUntilAvailable !== false) {
    await checkpoint.waitUntilAvailable({ timeoutMs: opts.timeoutMs });
  }
  return checkpoint;
}

/** Lists checkpoints on an open connection. @internal */
export function listCheckpoints(
  conn: Connection,
  opts: CheckpointListOptions,
  where: string
): Pages<Checkpoint> {
  rejectUnknownOptions(opts, LIST_KEYS, where);
  return new Pages(async (token) => {
    const page = token === undefined ? (opts.page ?? 1) : Number(token);
    const res = await call(() =>
      conn.client.v2.microvms.checkpoints.get({
        queryParameters: {
          ...(opts.microvmId === undefined
            ? {}
            : { microvmId: opts.microvmId }),
          page,
          ...(opts.perPage === undefined ? {} : { perPage: opts.perPage }),
        },
      })
    );
    const items = (res?.checkpoints ?? []).map(
      (checkpoint) => new Checkpoint(conn, toCheckpointInfo(checkpoint))
    );
    return {
      items,
      next: nextPageToken(res?.meta?.total, page, opts.perPage, items.length),
    };
  }, opts.page === undefined ? undefined : String(opts.page));
}

/** Reads one checkpoint on an open connection. @internal */
export async function getCheckpoint(
  conn: Connection,
  checkpointId: string
): Promise<Checkpoint> {
  if (!checkpointId?.trim()) {
    throw new MicroVMError("checkpoint id is required", {
      code: "INVALID_ARGUMENT",
    });
  }
  const res = await call(() =>
    conn.client.v2.microvms.checkpoints
      .byCheckpoint_id(checkpointId)
      .get()
  );
  return new Checkpoint(
    conn,
    toCheckpointInfo(required(res?.checkpoint, "the checkpoint"))
  );
}

/** Deletes one checkpoint on an open connection. @internal */
export async function deleteCheckpoint(
  conn: Connection,
  checkpointId: string
): Promise<boolean> {
  try {
    await call(() =>
      conn.client.v2.microvms.checkpoints
        .byCheckpoint_id(checkpointId)
        .delete()
    );
    return true;
  } catch (err) {
    if (err instanceof MicroVMNotFoundError) return false;
    throw err;
  }
}

/** A MicroVM checkpoint. */
export class Checkpoint {
  /** The record as last returned by the API. Call {@link refresh} to update it. */
  info: CheckpointInfo;

  /** @internal */
  constructor(
    private readonly conn: Connection,
    info: CheckpointInfo
  ) {
    this.info = info;
  }

  /** Starts a checkpoint. Resolves once it is available by default. */
  static async create(
    microvmId: string,
    opts: CheckpointCreateOptions = {}
  ): Promise<Checkpoint> {
    return createCheckpoint(connect(opts), microvmId, opts, "Checkpoint.create");
  }

  /** Fetches a checkpoint by id. */
  static async get(
    checkpointId: string,
    opts: ClientOptions = {}
  ): Promise<Checkpoint> {
    return getCheckpoint(connect(opts), checkpointId);
  }

  /** Lists checkpoints, newest first. */
  static list(opts: CheckpointListOptions = {}): Pages<Checkpoint> {
    return listCheckpoints(connect(opts), opts, "Checkpoint.list");
  }

  /** Deletes a checkpoint. Resolves false when it does not exist. */
  static delete(
    checkpointId: string,
    opts: ClientOptions = {}
  ): Promise<boolean> {
    return deleteCheckpoint(connect(opts), checkpointId);
  }

  get id(): string {
    return this.info.id;
  }
  get name(): string | undefined {
    return this.info.name;
  }
  get state(): CheckpointState {
    return this.info.status;
  }
  get status(): CheckpointState {
    return this.info.status;
  }
  get microvmId(): string | undefined {
    return this.info.microvmId;
  }
  get region(): string | undefined {
    return this.info.region;
  }
  get memoryBytes(): number | undefined {
    return this.info.memoryBytes;
  }
  get diskBytes(): number | undefined {
    return this.info.diskBytes;
  }
  get createdAt(): Date | undefined {
    return this.info.createdAt;
  }
  get failureReason(): string | undefined {
    return this.info.failureReason;
  }

  /** Re-reads the checkpoint from the API. */
  async refresh(): Promise<this> {
    this.info = (await getCheckpoint(this.conn, this.info.id)).info;
    return this;
  }

  /** Polls until the checkpoint is available. Throws when it fails. */
  async waitUntilAvailable(opts: WaitOptions = {}): Promise<this> {
    const timeoutMs = opts.timeoutMs ?? 300_000;
    const pollIntervalMs = opts.pollIntervalMs ?? 2_000;
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (this.info.status === "CHECKPOINT_AVAILABLE") return this;
      if (this.info.status === "CHECKPOINT_FAILED") {
        throw new MicroVMCheckpointFailedError(
          this.info.id,
          this.info.failureReason
        );
      }
      if (Date.now() >= deadline) {
        throw new MicroVMTimeoutError(
          `Timed out waiting for checkpoint ${this.info.id} (status: ${this.info.status})`
        );
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      await this.refresh();
    }
  }

  /** Deletes the checkpoint. */
  async delete(): Promise<boolean> {
    return deleteCheckpoint(this.conn, this.info.id);
  }
}
