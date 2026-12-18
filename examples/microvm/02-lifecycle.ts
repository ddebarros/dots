/**
 * Lifecycle: get, list, update tags, pause, resume, and delete.
 *
 *   npx tsx examples/microvm/02-lifecycle.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN. Pausing stops compute billing but the disk
 * and any checkpoints keep billing until they are deleted.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const suffix = Date.now().toString(36);
const vm = await MicroVM.create({
    name: `lifecycle-${suffix}`,
    source: {
        image: "ubuntu-26.04",
        region: "mkc1",
        size: { cpu: 1, memory: 2048 },
    },
    idleTimeout: "10m",
    autoResume: true,
    ingress: false,
    waitUntilEndpoint: false,
    tags: ["dots-microvm-example"],
});
process.once("SIGINT", () => void vm.delete().finally(() => process.exit(130)));

try {
    console.log(`1. created ${vm.id}: ${vm.state}`);

    await vm.update({ tags: ["dots-microvm-example", "updated"] });
    console.log(`2. tags: ${(vm.info.tags ?? []).join(", ")}`);

    await vm.pause();
    console.log(`3. paused: ${vm.state}`);

    await vm.resume();
    console.log(`4. resumed: ${vm.state}`);

    const listed = await MicroVM.list({
        tag: "dots-microvm-example",
        perPage: 10,
    }).nextItems();
    console.log(`5. example MicroVMs on this page: ${listed.length}`);
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
