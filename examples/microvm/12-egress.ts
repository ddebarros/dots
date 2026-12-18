/**
 * Egress allow list: a MicroVM that reaches only the hosts you name.
 *
 *   npx tsx examples/microvm/12-egress.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address) and the egress_policy feature on your team. You should see a
 * request to an allowed host succeed and a request to any other host fail.
 * With EGRESS_CREDENTIAL_HOST and EGRESS_CREDENTIAL_SECRET set, the policy
 * also injects a bearer secret for that host. Downstream code imports from
 * "@digitalocean/dots/microvm".
 *
 * The policy is fixed at create. With a policy set, direct connections out of
 * the MicroVM are dropped: only HTTP and HTTPS through the platform proxy to
 * an allowed destination work, so clients must honor the injected HTTP_PROXY /
 * HTTPS_PROXY variables. A policy cannot be combined with VPC networking.
 */
import { MicroVM } from "../../src/dots/microvm/index.js";

// 1. Check the team feature first, so a disabled flag is a note, not a crash.
const options = await MicroVM.options();
const egressFeature = options.features?.find(
    (feature) => feature.name === "egress_policy",
);
if (egressFeature?.enabled !== true) {
    console.log(
        "the egress_policy feature is not enabled for this team; nothing to run",
    );
    process.exit(0);
}

// 2. Build the allow list. api.github.com is always allowed; the optional
//    credential host is added when it is configured.
const allowedHosts = ["api.github.com"];
const credentialHost = process.env.EGRESS_CREDENTIAL_HOST;
const credentialSecret = process.env.EGRESS_CREDENTIAL_SECRET;
const credentials =
    credentialHost !== undefined && credentialSecret !== undefined
        ? [
              {
                  host: credentialHost,
                  pathPrefix: "/",
                  scheme: "bearer" as const,
                  secret: credentialSecret,
              },
          ]
        : undefined;
if (credentialHost !== undefined) allowedHosts.push(credentialHost);

// 3. Create the MicroVM. defaultAction "deny" turns the rules into an allow
//    list. ingress is off because nothing here serves HTTP.
const vm = await MicroVM.create({
    name: `egress-${Date.now().toString(36)}`,
    // egress_policy is not supported with a managed MicroVM image source,
    // so this example uses an OCI image.
    source: {
        ociImage: "docker.io/library/python:3.12-slim",
        region: "mkc1",
        size: { cpu: 1, memory: 2048 },
    },
    idleTimeout: "10m",
    ingress: false,
    waitUntilEndpoint: false,
    egress: {
        defaultAction: "deny",
        rules: allowedHosts.map((domain) => ({ domain })),
        ...(credentials === undefined ? {} : { credentials }),
    },
    tags: ["dots-microvm-example"],
});
process.once("SIGINT", () => void vm.delete().finally(() => process.exit(130)));

try {
    console.log(`1. ${vm.id}: ${vm.state}`);

    // 4. A request to the allowed host works. Python honors the proxy
    //    variables the platform injects.
    const allowed = await vm.exec([
        "python3",
        "-c",
        "import urllib.request as u; " +
            "q=u.Request('https://api.github.com/zen', headers={'User-Agent':'dots-microvm-example'}); " +
            "print(u.urlopen(q, timeout=15).status)",
    ]);
    console.log(
        `2. allowed api.github.com: exit ${allowed.exitCode}, ` +
            `${allowed.stdout.trim() || allowed.stderr.trim().slice(0, 160)}`,
    );
    if (allowed.exitCode !== 0) {
        throw new Error("the request to the allowed host failed");
    }

    // 5. A request to any other host fails: the proxy denies it.
    const denied = await vm.exec([
        "python3",
        "-c",
        "import urllib.request as u; " +
            "u.urlopen('https://example.com', timeout=15).read(1); print('ok')",
    ]);
    console.log(
        `3. denied example.com: exit ${denied.exitCode}, ` +
            `${denied.stderr.trim().slice(0, 160) || "no error"}`,
    );
    if (denied.exitCode === 0) {
        throw new Error("the request to a host that is not allowed worked");
    }

    // 6. The policy comes back on the record, but credential secrets do not.
    const policy = vm.info.egressPolicy;
    console.log(
        `4. record: defaultAction ${policy?.defaultAction ?? "none"}, ` +
            `${policy?.rules?.length ?? 0} rules, ` +
            `${policy?.credentials?.length ?? 0} credentials`,
    );
} finally {
    await vm.delete();
    console.log(`deleted ${vm.id}`);
}
