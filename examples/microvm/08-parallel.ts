/**
 * Run several MicroVMs at the same time.
 *
 *   npx tsx examples/microvm/08-parallel.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see three lines, one per MicroVM, and a total time
 * close to one MicroVM's time. Downstream code imports from
 * "@digitalocean/dots/microvm".
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

// 1. Record every MicroVM as it is created, so the finally block can delete
//    all of them even if one task fails.
const created: MicroVM[] = [];
process.once(
    "SIGINT",
    () =>
        void Promise.allSettled(created.map((vm) => vm.delete())).finally(() =>
            process.exit(130),
        ),
);

const started = Date.now();
try {
    // 2. Start three tasks at once. Each creates its own MicroVM and runs a
    //    command in it. ingress is off because these workloads serve nothing.
    const lines = await Promise.all(
        [0, 1, 2].map(async (i) => {
            const vm = await MicroVM.create({
                name: `parallel-${i}-${Date.now().toString(36)}`,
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
            created.push(vm);
            const result = await vm.shell(
                `echo "worker ${i} on $(hostname)"`,
            );
            return `${vm.id}: ${result.stdout.trim()}`;
        }),
    );

    // 3. Print what each one said.
    for (const line of lines) console.log(`3. ${line}`);
    console.log(
        `   3 MicroVMs in ${((Date.now() - started) / 1000).toFixed(1)} s`,
    );
} finally {
    // 4. Delete them all, also when a task failed.
    await Promise.allSettled(created.map((vm) => vm.delete()));
    console.log(`4. deleted ${created.length} MicroVMs`);
}
