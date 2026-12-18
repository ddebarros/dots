/**
 * Exec options: cwd, argv vs shell, base64 output, exit codes, the 60 s cap.
 *
 *   npx tsx examples/microvm/07-exec-options.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see the working directory, a shell string vs an
 * argv list, decoded base64 output, a non-zero exit code with stderr, and the
 * SDK refusing a timeout the API cannot honor. Downstream code imports from
 * "@digitalocean/dots/microvm".
 */
import {
    InvalidArgumentError,
    MicroVM,
} from "../../src/dots/microvm/index.js";

const vm = await MicroVM.create({
    name: `exec-options-${Date.now().toString(36)}`,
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
    // 1. cwd sets the working directory for this one command.
    const where = await vm.exec(["pwd"], { cwd: "/tmp" });
    console.log(`1. cwd: ${where.stdout.trim()}`);

    // 2. shell() is /bin/sh -lc, so pipes and && work. exec takes argv and
    //    runs the program directly, so the same text is one argument.
    const shell = await vm.shell("echo one two | wc -w");
    const argv = await vm.exec(["echo", "one two | wc -w"]);
    console.log(`2. shell string: ${shell.stdout.trim()}`);
    console.log(`   argv list: ${argv.stdout.trim()}`);

    // 3. encoding: "base64" returns base64 in stdout, which preserves bytes
    //    that are not valid UTF-8.
    const encoded = await vm.exec(["printf", "café"], { encoding: "base64" });
    console.log(
        `3. base64: ${encoded.stdout.trim()} -> ${Buffer.from(
            encoded.stdout,
            "base64",
        ).toString("utf8")}`,
    );

    // 4. A non-zero exit is a normal result, not an error. Read exitCode.
    const failed = await vm.exec(["sh", "-c", "echo oops >&2; exit 3"]);
    console.log(
        `4. exit ${failed.exitCode}, stderr: ${failed.stderr.trim()}`,
    );

    // 5. exec is synchronous. The API caps a command at 60 seconds, and the
    //    SDK rejects a larger timeout before sending anything.
    const quick = await vm.exec(["sleep", "1"], { timeoutMs: 30_000 });
    console.log(`5. finished with exit ${quick.exitCode}`);
    try {
        await vm.exec(["sleep", "2"], { timeoutMs: 120_000 });
        console.log("6. the SDK accepted a 120 s timeout (unexpected)");
    } catch (err) {
        if (!(err instanceof InvalidArgumentError)) throw err;
        console.log(`6. refused before sending: ${err.message}`);
    }

    // 6. stdin is always closed for exec; commands that wait for input end at
    //    once instead of hanging.
    const eof = await vm.exec(["cat"]);
    console.log(`7. cat with closed stdin: exit ${eof.exitCode}`);
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
