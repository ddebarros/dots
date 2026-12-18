/**
 * Metrics: read do.microvms.* samples from the public Insights PromQL API.
 *
 *   npx tsx examples/microvm/06-metrics.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN with Insights read scope. A new MicroVM can
 * take a minute to publish samples, so an empty summary is normal.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const vm = await MicroVM.create({
    name: `metrics-${Date.now().toString(36)}`,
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
    await vm.shell("python3 -c 'import time; time.sleep(5)'");

    const metrics = await vm.metrics({
        start: Date.now() - 15 * 60_000,
        end: Date.now(),
        step: "1m",
        series: false,
    });

    console.log(`1. cpu: ${(metrics.summary.cpuPct.avg ?? 0).toFixed(1)}% avg`);
    console.log(`2. memory peak: ${metrics.summary.memoryBytes.peak} bytes`);
    console.log(`3. active: ${metrics.summary.activeSeconds}s`);
    console.log(`4. series: ${metrics.series?.length ?? 0}`);
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
