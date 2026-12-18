/**
 * Access tokens: create, list, and revoke a token for one MicroVM.
 *
 *   npx tsx examples/microvm/15-access-tokens.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see a token created with its secret returned once,
 * both live tokens listed, one revoked, and the reduced list. Downstream code
 * imports from "@digitalocean/dots/microvm".
 *
 * The secret is shown only in the create response. List returns metadata and
 * never the value, so store the secret when you create the token. A token
 * without expiresInSeconds does not expire.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const vm = await MicroVM.create({
    name: `access-tokens-${Date.now().toString(36)}`,
    source: {
        image: "ubuntu-26.04",
        region: "mkc1",
        size: { cpu: 1, memory: 2048 },
    },
    idleTimeout: "10m",
    ingress: false,
    waitUntilEndpoint: false,
    tags: ["dots-microvm-example"],
});
process.once("SIGINT", () => void vm.delete().finally(() => process.exit(130)));

try {
    // 1. Create a token that expires in an hour.
    const created = await vm.createAccessToken("short-lived", 3600);
    const tokenId = created.accessToken.id;
    console.log(
        `1. created ${created.accessToken.name ?? "unnamed"} ` +
            `(${tokenId ?? "no id"}), secret returned once: ${
                created.secret !== undefined ? "yes" : "no"
            }`,
    );
    console.log(
        `   expires ${created.accessToken.expiresAt?.toISOString() ?? "never"}`,
    );

    // 2. Create a second token without an expiry.
    const forever = await vm.createAccessToken("no-expiry");
    console.log(
        `2. created ${forever.accessToken.name ?? "unnamed"} ` +
            `(${forever.accessToken.id ?? "no id"})`,
    );

    // 3. List the live tokens. Metadata only: no secrets.
    const live = await vm.listAccessTokens();
    console.log(
        `3. live tokens: ${live
            .map((token) => `${token.name ?? "unnamed"}:${token.id ?? "?"}`)
            .join(", ")}`,
    );

    // 4. Revoke the first one.
    if (tokenId !== undefined && tokenId !== null) {
        await vm.revokeAccessToken(tokenId);
        console.log(`4. revoked ${tokenId}`);
    }

    // 5. The remaining list no longer has it.
    const remaining = await vm.listAccessTokens();
    console.log(
        `5. remaining: ${remaining
            .map((token) => token.name ?? "unnamed")
            .join(", ")}`,
    );
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
