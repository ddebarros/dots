import type { Connection } from "./config.js";
import { call, required } from "./errors.js";
import {
  toMicroVMUrlInfo,
  type AddURLOptions,
  type MicroVMUrlInfo,
} from "./types.js";

/** Adds an HTTPS URL for one of the MicroVM's declared ports. */
export async function addUrlOn(
  conn: Connection,
  id: string,
  opts: AddURLOptions = {}
): Promise<MicroVMUrlInfo> {
  const res = await call(() =>
    conn.client.v2.microvms
      .byMicrovm_id(id)
      .urls.post(opts.port === undefined ? {} : { port: opts.port })
  );
  return toMicroVMUrlInfo(required(res?.url, "the url"));
}

/** Removes one URL by id. */
export async function removeUrlOn(
  conn: Connection,
  id: string,
  urlId: string
): Promise<void> {
  await call(() =>
    conn.client.v2.microvms
      .byMicrovm_id(id)
      .urls.byUrl_id(urlId)
      .delete()
  );
}
