/**
 * Checkpoints: capture a running MicroVM, restore a new one, clean up.
 *
 *   npx tsx examples/microvm/04-checkpoints.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN. A checkpoint captures memory and disk, so
 * it keeps billing until it is deleted.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const suffix = Date.now().toString(36);
const vm = await MicroVM.create({
    name: `checkpoint-source-${suffix}`,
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

let restored: MicroVM | undefined;
let checkpointId: string | undefined;
try {
    await vm.shell("mkdir -p /workspace");
    await vm.files.write("/workspace/state.txt", "captured state\n");

    const checkpoint = await vm.checkpoint({ name: `checkpoint-${suffix}` });
    checkpointId = checkpoint.id ?? undefined;
    if (checkpointId === undefined) {
        throw new Error("the API did not return a checkpoint id");
    }
    console.log(`1. checkpoint ${checkpointId}: ${checkpoint.status}`);

    restored = await MicroVM.create({
        name: `checkpoint-restore-${suffix}`,
        source: { checkpointId },
        idleTimeout: "10m",
        ingress: false,
        waitUntilEndpoint: false,
        tags: ["dots-microvm-example"],
    });
    console.log(`2. restored ${restored.id}: ${restored.state}`);

    const content = new TextDecoder().decode(
        await restored.files.read("/workspace/state.txt"),
    );
    console.log(`3. restored content: ${JSON.stringify(content)}`);

    await restored.delete();
    restored = undefined;
    await vm.deleteCheckpoint(checkpointId);
    console.log(`4. deleted checkpoint ${checkpointId}`);
    checkpointId = undefined;
} finally {
    if (restored !== undefined) await restored.delete();
    if (checkpointId !== undefined) {
        await vm.deleteCheckpoint(checkpointId).catch(() => undefined);
    }
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
