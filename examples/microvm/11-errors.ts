/**
 * Errors: what the SDK throws, and how to catch it.
 *
 *   npx tsx examples/microvm/11-errors.ts
 *
 * Needs DIGITALOCEAN_ACCESS_TOKEN (and DIGITALOCEAN_API_URL for a non-default
 * API address). You should see six cases, each with the class name, status and
 * request id. The wrong-token call and the empty-token call affect that one
 * call only; the environment is not changed. Downstream code imports from
 * "@digitalocean/dots/microvm".
 */
import {
    InvalidArgumentError,
    MicroVM,
    MicroVMClient,
    MicroVMError,
    MicroVMFeatureDisabledError,
    MicroVMNotFoundError,
    MicroVMValidationError,
    MissingTokenError,
} from "../../src/dots/microvm/index.js";

const suffix = Date.now().toString(36);
const source = {
    image: "ubuntu-26.04",
    region: "mkc1",
    size: { cpu: 1, memory: 2048 },
} as const;

function report(label: string, err: MicroVMError): void {
    console.log(`${label}. ${err.constructor.name}: ${err.message}`);
    console.log(
        `   status ${err.status ?? 0}, code ${err.code}, ` +
            `requestId ${err.requestId ?? "none"}`,
    );
}

// 1. NotFoundError (404): no MicroVM has this id.
try {
    await MicroVM.get("00000000-0000-0000-0000-000000000000");
} catch (err) {
    if (!(err instanceof MicroVMNotFoundError)) throw err;
    report("1", err);
}

// 2. InvalidArgumentError: the SDK rejects a bad name before any request, so
//    status is 0 and there is no request id.
try {
    await MicroVM.create({ name: "Bad Name", source });
} catch (err) {
    if (!(err instanceof InvalidArgumentError)) throw err;
    report("2", err);
}

// 3. ValidationError (400 or 422): the API rejects the size pair. cpu/memory
//    must be one of 1/2048, 2/4096, 8/16384, or 16/32768.
try {
    const created = await MicroVM.create({
        name: `errors-${suffix}`,
        source: { ...source, size: { cpu: 3, memory: 1024 } },
        ingress: false,
        waitUntilEndpoint: false,
    });
    console.log("3. the API accepted the size (unexpected)");
    await created.delete();
} catch (err) {
    if (!(err instanceof MicroVMValidationError)) throw err;
    report("3", err);
}

// 4. MissingTokenError: an empty token is not silently replaced by the
//    environment token; the SDK says what is missing.
try {
    await MicroVM.options({ token: "" });
} catch (err) {
    if (!(err instanceof MissingTokenError)) throw err;
    report("4", err);
}

// 5. Authentication (401): a wrong token, passed to this one call only. The
//    SDK maps it to the base MicroVMError with the HTTP status.
try {
    await MicroVM.options({ token: "not-a-real-token" });
    console.log("5. the API accepted the token (unexpected)");
} catch (err) {
    if (!(err instanceof MicroVMError)) throw err;
    report("5", err);
}

// 6. FeatureDisabledError: team-level features come from the options
//    endpoint. assertFeature throws when the flag is off, before the gated
//    operation is attempted.
try {
    await new MicroVMClient().assertFeature("definitely_not_a_feature");
    console.log("6. the feature is enabled (unexpected)");
} catch (err) {
    if (!(err instanceof MicroVMFeatureDisabledError)) throw err;
    report("6", err);
    console.log(`   feature: ${err.feature ?? "unknown"}`);
}
