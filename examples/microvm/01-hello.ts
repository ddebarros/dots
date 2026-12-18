/**
 * Hello MicroVM: create one, run two commands, delete it.
 *
 *   npx tsx examples/microvm/01-hello.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see the echo text, the kernel line, and the exit
 * code. Downstream code imports from "@digitalocean/dots/microvm".
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const vm = await MicroVM.create({
    name: `hello-${Date.now().toString(36)}`,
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
    console.log(`1. ${vm.id} is ${vm.state} in ${vm.region}`);

    const hello = await vm.exec(["echo", "Hello from a MicroVM"]);
    console.log(`2. ${hello.stdout.trim()} (exit ${hello.exitCode})`);

    const uname = await vm.shell("uname -a");
    console.log(`3. ${uname.stdout.trim()}`);
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
