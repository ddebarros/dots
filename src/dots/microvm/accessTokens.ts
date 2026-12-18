import type { Microvm_access_token } from "../models/index.js";
import type { Access_tokensPostResponse_access_token } from "../v2/microvms/item/access_tokens/index.js";
import type { Connection } from "./config.js";
import { call, required } from "./errors.js";

/** Access token metadata. The secret exists only in the create response. */
export interface AccessTokenInfo {
  id?: string;
  microvmId?: string;
  name?: string;
  createdAt?: Date;
  expiresAt?: Date;
}

export interface CreateAccessTokenResult {
  accessToken: AccessTokenInfo;
  /** The token value. The API returns it once, at create time, and never again. */
  secret?: string;
}

function toAccessTokenInfo(
  token: Microvm_access_token | Access_tokensPostResponse_access_token | null | undefined
): AccessTokenInfo {
  return {
    ...(token?.id === undefined || token.id === null ? {} : { id: token.id }),
    ...(token?.microVmId === undefined || token.microVmId === null
      ? {}
      : { microvmId: token.microVmId }),
    ...(token?.name === undefined || token.name === null
      ? {}
      : { name: token.name }),
    ...(token?.createdAt === undefined || token.createdAt === null
      ? {}
      : { createdAt: token.createdAt }),
    ...(token?.expiresAt === undefined || token.expiresAt === null
      ? {}
      : { expiresAt: token.expiresAt }),
  };
}

export async function createAccessTokenOn(
  conn: Connection,
  id: string,
  name: string,
  expiresInSeconds?: number
): Promise<CreateAccessTokenResult> {
  const res = await call(() =>
    conn.client.v2.microvms.byMicrovm_id(id).access_tokens.post({
      name,
      ...(expiresInSeconds === undefined ? {} : { expiresInSeconds }),
    })
  );
  const token = required(res?.accessToken, "the access token");
  const secret = token.token ?? undefined;
  return {
    accessToken: toAccessTokenInfo(token),
    ...(secret === undefined ? {} : { secret }),
  };
}

export async function listAccessTokensOn(
  conn: Connection,
  id: string
): Promise<AccessTokenInfo[]> {
  const res = await call(() =>
    conn.client.v2.microvms.byMicrovm_id(id).access_tokens.get()
  );
  return (res?.accessTokens ?? []).map(toAccessTokenInfo);
}

export async function revokeAccessTokenOn(
  conn: Connection,
  id: string,
  tokenId: string
): Promise<void> {
  await call(() =>
    conn.client.v2.microvms
      .byMicrovm_id(id)
      .access_tokens.byToken_id(tokenId)
      .delete()
  );
}
