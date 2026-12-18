/**
 * `@digitalocean/dots/microvm`: DigitalOcean MicroVMs on `/v2/microvms` and
 * the public Insights API. Hand-written, laid out like
 * `@digitalocean/dots/sandbox`; every JSON call goes through the generated
 * DoTS client.
 */
export { MicroVMClient } from "./client.js";
export {
  Checkpoint,
  type CheckpointCreateOptions,
  type CheckpointInfo,
  type CheckpointListOptions,
  type CheckpointState,
} from "./checkpoints.js";
export { Files, Files as MicroVMFiles } from "./files.js";
export { MicroVMImage } from "./images.js";
export { MicroVM } from "./microvm.js";
export { Pages } from "./pages.js";
export type { ClientOptions } from "./config.js";
export type {
  AccessTokenInfo,
  CreateAccessTokenResult,
} from "./accessTokens.js";
export * from "./errors.js";
export * from "./types.js";
export { MicroVM as default } from "./microvm.js";
