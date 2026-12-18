/**
 * Environment, command, HTTP port, and auto-resume.
 *
 *   npx tsx examples/microvm/13-environment.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see a variable set at create read inside the guest,
 * the custom command that is PID 1, the HTTP port declared on the record, the
 * value never coming back from the API, and exec resuming a paused MicroVM.
 * Downstream code imports from "@digitalocean/dots/microvm".
 *
 * env is set at create and is the way to pass secrets: the API never returns
 * the values. `command` replaces the OCI image's CMD; `entrypoint` replaces
 * its ENTRYPOINT. Both are only valid with an OCI image source, not a managed
 * MicroVM image or a checkpoint.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

// 1. Create with an environment, a long-running command, a non-default HTTP
//    port, and auto-resume on. ports may omit the HTTP port; the SDK adds it.
const vm = await MicroVM.create({
    name: `environment-${Date.now().toString(36)}`,
    // command and entrypoint are only valid with an OCI image source, so this
    // example uses an OCI image rather than the managed Ubuntu image.
    source: {
        ociImage: "docker.io/library/python:3.12-slim",
        region: "mkc1",
        size: { cpu: 1, memory: 2048 },
    },
    idleTimeout: "10m",
    autoResume: true,
    httpPort: 9000,
    httpProtocol: "http",
    ports: [9000],
    env: {
        GREETING: "hi from env",
        API_SECRET: "s3cr3t-value",
    },
    command: ["python3", "-c", "import time; time.sleep(3600)"],
    ingress: false,
    waitUntilEndpoint: false,
    tags: ["dots-microvm-example"],
});
process.once("SIGINT", () => void vm.delete().finally(() => process.exit(130)));

try {
    console.log(
        `1. ${vm.id}: autoResume ${vm.info.autoResume}, ` +
            `ports ${(vm.info.ports ?? []).join(",")}`,
    );

    // 2. Read the environment inside the guest.
    const greeting = await vm.exec([
        "python3",
        "-c",
        "import os; print(os.environ['GREETING'])",
    ]);
    console.log(`2. GREETING inside the guest: ${greeting.stdout.trim()}`);

    // 3. The custom command is PID 1. /proc/1/cmdline separates arguments
    //    with NUL bytes.
    const pid1 = await vm.exec([
        "sh",
        "-c",
        "tr '\\0' ' ' < /proc/1/cmdline",
    ]);
    console.log(`3. PID 1: ${pid1.stdout.trim()}`);

    // 4. The secret is readable inside but is not on the API record.
    const secret = await vm.exec([
        "python3",
        "-c",
        "import os; print(len(os.environ['API_SECRET']))",
    ]);
    console.log(`4. API_SECRET length inside: ${secret.stdout.trim()}`);
    console.log(
        `   secret in the API record: ${
            JSON.stringify(vm.info).includes("s3cr3t-value") ? "yes" : "no"
        }`,
    );

    // 5. Pause, then run a command without calling resume(). autoResume makes
    //    the command resume the MicroVM first.
    await vm.pause();
    console.log(`5. paused: ${vm.state}`);
    const resumed = await vm.exec(["echo", "resumed by exec"]);
    await vm.refresh();
    console.log(`6. ${resumed.stdout.trim()}, state ${vm.state}`);
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
