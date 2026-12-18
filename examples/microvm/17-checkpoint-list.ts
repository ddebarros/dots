/**
 * Checkpoints: create two, list them, then delete them.
 *
 *   npx tsx examples/microvm/17-checkpoint-list.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see each checkpoint reach CHECKPOINT_AVAILABLE, the
 * list scoped to this MicroVM, and every checkpoint deleted. Downstream code
 * imports from "@digitalocean/dots/microvm".
 *
 * checkpoint() waits until the capture is available by default. A checkpoint
 * stores memory and disk, so it keeps billing until it is deleted. Restoring
 * one into a new MicroVM is in 04-checkpoints.ts.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const suffix = Date.now().toString(36);
const vm = await MicroVM.create({
    name: `checkpoint-list-${suffix}`,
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

const checkpointIds: string[] = [];
try {
    // 1. Capture two checkpoints. Each call waits for availability.
    for (const label of ["first", "second"]) {
        const checkpoint = await vm.checkpoint({
            name: `checkpoint-${suffix}-${label}`,
        });
        console.log(
            `1. ${checkpoint.name ?? label}: ${checkpoint.status}, ` +
                `memory ${checkpoint.memoryBytes ?? "?"} bytes, ` +
                `disk ${checkpoint.diskBytes ?? "?"} bytes`,
        );
        if (checkpoint.id !== undefined && checkpoint.id !== null) {
            checkpointIds.push(checkpoint.id);
        }
    }

    // 2. List this MicroVM's checkpoints. The list is scoped by the SDK; page
    //    and perPage are optional.
    const listed = await vm.listCheckpoints({ perPage: 100 }).nextItems();
    console.log(`2. ${listed.length} checkpoint(s) for ${vm.id}`);
    for (const checkpoint of listed) {
        console.log(
            `   ${checkpoint.id ?? "?"}  ${checkpoint.name ?? "unnamed"}  ` +
                `${checkpoint.status ?? "unknown"}`,
        );
    }
} finally {
    // 3. Delete every checkpoint this script made, then the MicroVM.
    for (const checkpointId of checkpointIds) {
        await vm.deleteCheckpoint(checkpointId).catch(() => undefined);
        console.log(`3. deleted checkpoint ${checkpointId}`);
    }
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
