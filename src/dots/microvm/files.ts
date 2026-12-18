/**
 * Files in a MicroVM: `/v2/microvms/{id}/files`.
 *
 * Every call goes through the generated client. The API caps a file at 64 MiB,
 * needs an absolute guest path, and needs the parent directory to exist.
 */
import { createReadStream } from "node:fs";
import { stat, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import type { Connection } from "./config.js";
import { call, InvalidArgumentError } from "./errors.js";
import type { FileBody, FileWriteOptions } from "./types.js";

const MAX_FILE_BYTES = 64 * 1024 * 1024;

/** File operations for one MicroVM. Every path is absolute in the guest. */
export class Files {
  /** @internal */
  constructor(
    private readonly conn: Connection,
    private readonly id: string
  ) {}

  /**
   * Writes a file. Strings and Uint8Array bodies compute Content-Length
   * automatically; streams must supply `contentLength` because the API
   * rejects chunked transfers.
   */
  async write(
    path: string,
    data: FileBody,
    options: FileWriteOptions = {}
  ): Promise<void> {
    assertAbsolutePath(path);
    const contentLength = contentLengthOf(data, options);
    if (contentLength > MAX_FILE_BYTES) {
      throw new InvalidArgumentError("File exceeds the 64 MiB API limit");
    }
    const bytes = await toBytes(data);
    if (bytes.byteLength !== contentLength) {
      throw new InvalidArgumentError(
        `Content-Length ${contentLength} does not match the body (${bytes.byteLength} bytes)`
      );
    }
    const buffer = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    const client = this.conn.client;
    const id = this.id;
    await call(() =>
      client.v2.microvms.byMicrovm_id(id).files.put(buffer, {
        queryParameters: {
          path,
          ...(options.mode === undefined ? {} : { mode: options.mode }),
          ...(options.uid === undefined ? {} : { uid: options.uid }),
          ...(options.gid === undefined ? {} : { gid: options.gid }),
          ...(options.sha256 === undefined
            ? {}
            : { sha256: options.sha256 }),
        },
      })
    );
  }

  /** Reads a file into memory. The API caps reads at 64 MiB. */
  async read(path: string): Promise<Uint8Array> {
    assertAbsolutePath(path);
    const client = this.conn.client;
    const id = this.id;
    const response = await call(() =>
      client.v2.microvms.byMicrovm_id(id).files.get({
        queryParameters: { path },
      })
    );
    return new Uint8Array(response ?? new ArrayBuffer(0));
  }

  /** Reads a local file and streams it into the MicroVM. */
  async upload(
    localPath: string,
    remotePath: string,
    options: FileWriteOptions = {}
  ): Promise<void> {
    assertAbsolutePath(remotePath);
    const info = await stat(localPath);
    if (!info.isFile()) {
      throw new InvalidArgumentError(`${localPath} is not a regular file`);
    }
    if (info.size > MAX_FILE_BYTES) {
      throw new InvalidArgumentError("File exceeds the 64 MiB API limit");
    }
    await this.write(remotePath, createReadStream(localPath), {
      ...options,
      contentLength: info.size,
    });
  }

  /** Reads a remote file and writes it locally. */
  async download(remotePath: string, localPath: string): Promise<void> {
    const bytes = await this.read(remotePath);
    await writeFile(localPath, bytes);
  }
}

function contentLengthOf(data: FileBody, options: FileWriteOptions): number {
  if (typeof data === "string") return Buffer.byteLength(data);
  if (data instanceof Uint8Array) return data.byteLength;
  if (options.contentLength !== undefined) return options.contentLength;
  throw new InvalidArgumentError(
    "Streaming uploads must set contentLength; the API rejects chunked transfers"
  );
}

async function toBytes(body: FileBody): Promise<Uint8Array> {
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof Uint8Array) return body;
  const chunks: Uint8Array[] = [];
  if (body instanceof Readable) {
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
  } else {
    const reader = (body as ReadableStream<Uint8Array>).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function assertAbsolutePath(path: string): void {
  if (!path.startsWith("/") || path.includes("\0")) {
    throw new InvalidArgumentError(`File path must be absolute: ${path}`);
  }
}
