/**
 * Upload and download a file, with SHA-256 verification in both directions.
 *
 *   npx tsx examples/microvm/16-upload-download.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see a 1 MiB random file uploaded, the digest the
 * guest computes, and the same digest after downloading it back. Downstream
 * code imports from "@digitalocean/dots/microvm".
 *
 * The API caps a file at 64 MiB, needs an absolute guest path, and needs the
 * parent directory to exist. upload() streams from disk; write() takes a
 * string, bytes, or a stream, and a stream must set contentLength. Pass sha256
 * to have the API verify the body before it replaces the target. See
 * 03-files.ts for write/read of a small file.
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MicroVM } from "../../src/dots/microvm/index.js";

const vm = await MicroVM.create({
    name: `upload-${Date.now().toString(36)}`,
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
const dir = await mkdtemp(join(tmpdir(), "dots-microvm-"));

try {
    // 1. Make a local 1 MiB file and remember its digest.
    const local = join(dir, "upload.bin");
    const copy = join(dir, "copy.bin");
    const data = randomBytes(1024 * 1024);
    await writeFile(local, data);
    const digest = createHash("sha256").update(data).digest("hex");
    console.log(`1. local: ${data.byteLength} bytes, sha256 ${digest}`);

    // 2. Upload it. The guest path must exist and be absolute.
    await vm.shell("mkdir -p /workspace");
    await vm.files.upload(local, "/workspace/upload.bin", { sha256: digest });
    console.log("2. uploaded /workspace/upload.bin");

    // 3. Check the digest inside the guest.
    const guest = await vm.exec(["sha256sum", "/workspace/upload.bin"]);
    const guestDigest = guest.stdout.trim().split(/\s+/)[0] ?? "";
    console.log(`3. guest sha256: ${guestDigest}`);
    if (guestDigest !== digest) throw new Error("the guest digest differs");

    // 4. Download it and compare the digest on this side.
    await vm.files.download("/workspace/upload.bin", copy);
    const back = await readFile(copy);
    const backDigest = createHash("sha256").update(back).digest("hex");
    console.log(`4. downloaded: ${back.byteLength} bytes, sha256 ${backDigest}`);
    if (backDigest !== digest) throw new Error("the download digest differs");

    console.log("5. round trip OK");
} finally {
    await vm.delete();
    await rm(dir, { recursive: true, force: true });
    console.log(`deleted ${vm.id} and the local temp directory`);
}
