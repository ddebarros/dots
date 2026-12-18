/**
 * Private registry image: create a MicroVM with registry credentials.
 *
 *   REGISTRY_IMAGE=123456789012.dkr.ecr.us-east-1.amazonaws.com/app:tag \
 *   REGISTRY_USERNAME=reader \
 *   REGISTRY_PASSWORD=... \
 *   npx tsx examples/microvm/18-registry.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address), plus the three REGISTRY_* variables and the
 * registry_credentials feature on your team. Without the variables the script
 * explains what to set and exits 0. With them, the image is pulled with the
 * credentials, a command runs, and the MicroVM is deleted. Downstream code
 * imports from "@digitalocean/dots/microvm".
 *
 * The credentials are used to pull the image only and are never returned by
 * the API. Use a reader token scoped to the registry, not a personal token.
 * registry_credential is only for registries other than DigitalOcean Container
 * Registry: a DOCR image is pulled through the team's registry integration and
 * the API rejects a credential for it.
 */
import {
    MicroVM,
    MicroVMFeatureDisabledError,
} from "../../src/dots/microvm/index.js";

// 1. Read the registry settings. Without them there is nothing to pull.
const image = process.env.REGISTRY_IMAGE;
const username = process.env.REGISTRY_USERNAME;
const password = process.env.REGISTRY_PASSWORD;
if (
    image === undefined ||
    username === undefined ||
    password === undefined
) {
    console.log(
        "set REGISTRY_IMAGE, REGISTRY_USERNAME, and REGISTRY_PASSWORD " +
            "to run this example; nothing was created",
    );
    process.exit(0);
}

// 2. The credential injection is a team-level feature.
const options = await MicroVM.options();
const feature = options.features?.find(
    (entry) => entry.name === "registry_credentials",
);
if (feature?.enabled !== true) {
    console.log(
        "the registry_credentials feature is not enabled for this team; " +
            "nothing was created",
    );
    process.exit(0);
}

// 3. Create from the private image. source.region and size are required.
let vm: MicroVM;
try {
    vm = await MicroVM.create({
        name: `registry-${Date.now().toString(36)}`,
        source: {
            ociImage: image,
            region: "mkc1",
            size: { cpu: 1, memory: 2048 },
            registryCredential: { username, password },
        },
        idleTimeout: "10m",
        ingress: false,
        waitUntilEndpoint: false,
        tags: ["dots-microvm-example"],
    });
} catch (err) {
    if (err instanceof MicroVMFeatureDisabledError) {
        console.log(`registry credentials are disabled: ${err.message}`);
        process.exit(0);
    }
    throw err;
}
process.once("SIGINT", () => void vm.delete().finally(() => process.exit(130)));

try {
    console.log(`1. ${vm.id} from ${image}: ${vm.state}`);

    // 4. Run a command in the private image.
    const uname = await vm.exec(["uname", "-a"]);
    console.log(`2. ${uname.stdout.trim()}`);

    // 5. The record shows the source image but never the credentials.
    console.log(`3. source: ${vm.info.source?.ociImage ?? "unknown"}`);
    console.log(
        `   password in the API record: ${
            JSON.stringify(vm.info).includes(password) ? "yes" : "no"
        }`,
    );
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
