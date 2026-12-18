/**
 * MicroVMClient: bind a token and API address once, read options, then create,
 * get, list, connect, and delete.
 *
 *   npx tsx examples/microvm/10-client.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see the team's default region, sizes, limits and
 * enabled features, a MicroVM created through the client, a wrong-token call
 * fail with 401, and the client's own token still work. Downstream code
 * imports from "@digitalocean/dots/microvm".
 */
import {
    MicroVM,
    MicroVMClient,
    MicroVMError,
} from "../../src/dots/microvm/index.js";

// 1. Make a client from the environment. Do not hard-code a token.
const token = process.env.DIGITALOCEAN_ACCESS_TOKEN;
if (!token) throw new Error("set DIGITALOCEAN_ACCESS_TOKEN");
const client = new MicroVMClient({
    token,
    apiUrl: process.env.DIGITALOCEAN_API_URL,
});

// 2. Options are cached by the client (five minutes by default). They carry
//    the region, sizes, prices, account limits, and team feature flags.
const options = await client.options();
const enabled = (options.features ?? []).filter(
    (feature) => feature.enabled === true,
);
console.log(
    `2. default region: ${options.defaultRegion ?? "unknown"}; ` +
        `${options.sizes?.length ?? 0} sizes; ${enabled.length} features on`,
);
const limits = options.accountLimits;
console.log(
    `3. limits: ${limits?.maxTotalCount ?? "?"} MicroVMs, ` +
        `${limits?.maxMemoryBytes ?? "?"} bytes memory, ` +
        `${limits?.maxDiskBytes ?? "?"} bytes disk`,
);
const pricing = options.resourcePricing;
console.log(
    `4. pricing: $${pricing?.pricePerVcpuHour ?? "?"}/vCPU-hour, ` +
        `$${pricing?.pricePerGibMemoryHour ?? "?"}/GiB-memory-hour`,
);

// 5. Create through the client. The finally block deletes it.
const vm = await client.create({
    name: `client-${Date.now().toString(36)}`,
    source: {
        image: "ubuntu-26.04",
        region: options.defaultRegion ?? "mkc1",
        size: { cpu: 1, memory: 2048 },
    },
    idleTimeout: "10m",
    ingress: false,
    waitUntilEndpoint: false,
    tags: ["dots-microvm-example"],
});
process.once("SIGINT", () => void vm.delete().finally(() => process.exit(130)));
try {
    console.log(`5. create: ${vm.id}, state ${vm.state}`);

    // 6. get and list behave like the static methods.
    console.log(`6. get: state ${(await client.get(vm.id)).state}`);
    const listed = await client
        .list({ name: vm.name, perPage: 10 })
        .nextItems();
    console.log(`7. list: found ${listed.filter((item) => item.id === vm.id).length}`);

    // 8. connect fetches and resumes a paused MicroVM. It is already running.
    const connected = await client.connect(vm.id);
    console.log(`8. connect: state ${connected.state}`);

    // 9. A per-call token wins over the client's. This one is wrong, so the
    //    API answers 401. The error is the base MicroVMError here because the
    //    API does not use a more specific code for authentication.
    try {
        await MicroVM.get(vm.id, { token: "not-a-real-token" });
        console.log("9. override: accepted (unexpected)");
    } catch (err) {
        if (!(err instanceof MicroVMError)) throw err;
        console.log(
            `9. override: ${err.constructor.name}, status ${err.status}, ` +
                `code ${err.code}, requestId ${err.requestId ?? "none"}`,
        );
    }

    // 10. The client's token still works.
    console.log(`10. again: state ${(await client.get(vm.id)).state}`);
} finally {
    // 11. Delete the MicroVM.
    await vm.delete();
    console.log(`11. deleted ${vm.id}`);
}
