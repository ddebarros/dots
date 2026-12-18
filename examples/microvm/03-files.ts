/**
 * Files: write, read, and stat a file through the MicroVM file API.
 *
 *   npx tsx examples/microvm/03-files.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN. The API accepts at most 64 MiB per file,
 * requires an absolute path, and needs the parent directory to exist.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const vm = await MicroVM.create({
    name: `files-${Date.now().toString(36)}`,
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
    await vm.shell("mkdir -p /workspace");
    await vm.files.write("/workspace/hello.txt", "hello from the file API\n", {
        mode: "0644",
    });

    const bytes = await vm.files.read("/workspace/hello.txt");
    console.log(`1. read ${bytes.byteLength} bytes`);
    console.log(`2. content: ${new TextDecoder().decode(bytes).trim()}`);

    const listing = await vm.exec(["ls", "-l", "/workspace/hello.txt"]);
    console.log(`3. ${listing.stdout.trim()}`);
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
