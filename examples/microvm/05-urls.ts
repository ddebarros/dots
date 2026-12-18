/**
 * URLs: run an HTTP server and reach it through a MicroVM preview URL.
 *
 *   npx tsx examples/microvm/05-urls.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN. The URL requires a DigitalOcean token in
 * the Authorization header; it is not an anonymous link.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

const token = process.env.DIGITALOCEAN_ACCESS_TOKEN;
if (!token) throw new Error("set DIGITALOCEAN_ACCESS_TOKEN");

const vm = await MicroVM.create({
    name: `urls-${Date.now().toString(36)}`,
    source: {
        image: "ubuntu-26.04",
        region: "mkc1",
        size: { cpu: 1, memory: 2048 },
    },
    idleTimeout: "10m",
    autoResume: true,
    ingress: true,
    ports: [8000],
    waitUntilEndpoint: false,
    tags: ["dots-microvm-example"],
});
process.once("SIGINT", () => void vm.delete().finally(() => process.exit(130)));

try {
    await vm.shell(
        "mkdir -p /workspace && cd /workspace && " +
            "printf 'hello from a MicroVM\\n' > index.html && " +
            "nohup python3 -m http.server 8000 >/tmp/http.log 2>&1 &",
    );

    const url = await vm.addUrl({ port: 8000 });
    console.log(`1. URL ${url.id ?? "unknown"} is ${url.status ?? "pending"}`);

    let hostname: string | undefined;
    const deadline = Date.now() + 120_000;
    while (hostname === undefined) {
        await vm.refresh();
        const active = vm.info.urls?.find(
            (candidate) =>
                candidate.port === 8000 &&
                candidate.status === "ACTIVE" &&
                typeof candidate.hostname === "string" &&
                candidate.hostname.length > 0,
        );
        if (active?.hostname !== undefined && active.hostname !== null) {
            hostname = active.hostname;
            break;
        }
        if (Date.now() >= deadline) throw new Error("the URL did not become active");
        await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    const request = () =>
        fetch(`https://${hostname}/index.html`, {
            headers: { authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(20_000),
        });
    let response = await request();
    for (let attempt = 0; attempt < 10 && !response.ok; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        response = await request();
    }
    console.log(`2. HTTP ${response.status}`);
    console.log(`3. ${(await response.text()).split("\n")[0]?.trim() ?? ""}`);
    if (!response.ok) {
        throw new Error(`the preview URL returned HTTP ${response.status}`);
    }

    if (url.id !== undefined && url.id !== null) {
        await vm.removeUrl(url.id);
        console.log(`4. removed URL ${url.id}`);
    }
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
