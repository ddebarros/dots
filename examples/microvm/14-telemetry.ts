/**
 * Telemetry: enable metrics and logs, then read them back.
 *
 *   npx tsx examples/microvm/14-telemetry.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN with Insights access (and
 * DIGITALOCEAN_API_URL for a non-default API address). You should see the
 * enabled signals, a metrics summary, and any lifecycle logs that have
 * arrived. Logs and metrics are opt-in and can lag by a minute or more, so an
 * empty result is normal on a new MicroVM. Downstream code imports from
 * "@digitalocean/dots/microvm".
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const vm = await MicroVM.create({
    name: `telemetry-${Date.now().toString(36)}`,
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
    // 1. Turn both signals on. setTelemetry returns the resulting state.
    const signals = await vm.setTelemetry({ metrics: true, logs: true });
    console.log(
        `1. metrics ${signals.metrics ?? false}, logs ${signals.logs ?? false}, ` +
            `traces ${signals.traces ?? false}`,
    );

    // 2. Generate a little activity.
    await vm.shell("echo telemetry-example-1; echo telemetry-example-2");
    await new Promise((resolve) => setTimeout(resolve, 8_000));

    // 3. Read lifecycle logs for the last 15 minutes. text searches the body,
    //    service name, and URN.
    const logs = await vm.logs({
        start: Date.now() - 15 * 60_000,
        end: Date.now(),
        limit: 50,
    });
    console.log(`2. logs: ${logs.length}`);
    for (const entry of logs.slice(0, 3)) {
        console.log(
            `   ${entry.timestamp ?? "no timestamp"} ` +
                `${JSON.stringify(entry.body).slice(0, 120)}`,
        );
    }

    // 4. Read the do.microvms.* summary. series: false keeps only the summary.
    const metrics = await vm.metrics({
        start: Date.now() - 15 * 60_000,
        end: Date.now(),
        step: "1m",
        series: false,
    });
    console.log(
        `3. cpu ${(metrics.summary.cpuPct.avg ?? 0).toFixed(1)}% avg, ` +
            `memory peak ${metrics.summary.memoryBytes.peak ?? 0} bytes, ` +
            `active ${metrics.summary.activeSeconds ?? 0}s`,
    );
    console.log(`4. series included: ${metrics.series !== undefined}`);
} finally {
    // 5. Telemetry is per resource; turn it off again before deleting.
    await vm.setTelemetry({ metrics: false, logs: false }).catch(() => undefined);
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
