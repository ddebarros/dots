import nock from "nock";
import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import {
  Checkpoint,
  InvalidArgumentError,
  MicroVM,
  MicroVMAuthenticationError,
  MicroVMClient,
  MicroVMFeatureDisabledError,
  MicroVMImage,
  MicroVMNotFoundError,
} from "../../src/dots/microvm/index.js";
import {
  API,
  CHECKPOINT_ID,
  OPTS,
  URL_ID,
  VM_ID,
  VM_ID_2,
  VM_ID_3,
  api,
  rawCheckpoint,
  rawMicroVM,
} from "./microvm-helpers.js";

const IMAGE = "docker.io/library/nginx:latest";

const CREATE = {
  name: "agent-1",
  source: {
    ociImage: IMAGE,
    region: "mkc1",
    size: { cpu: 2, memory: 4096 },
  },
  idleTimeout: "5m",
  env: { APP_ENV: "sandbox" },
  httpPort: 8080,
  ports: [3000],
  tags: ["agent"],
  waitUntilRunning: false,
  ingress: false,
  waitUntilEndpoint: false,
};

describe("MicroVM", () => {
  const env = process.env;

  beforeEach(() => {
    process.env = { ...env };
    delete process.env.DIGITALOCEAN_ACCESS_TOKEN;
    delete process.env.DIGITALOCEAN_TOKEN;
    delete process.env.DO_API_TOKEN;
    delete process.env.DIGITALOCEAN_API_URL;
  });
  afterEach(() => {
    process.env = env;
    nock.cleanAll();
  });

  it("creates from an ociImage and maps the request", async () => {
    let body: Record<string, unknown> | undefined;
    api()
      .post("/v2/microvms", (candidate) => {
        body = candidate as Record<string, unknown>;
        return true;
      })
      .reply(201, { microvm: rawMicroVM() });

    const vm = await MicroVM.create({ ...OPTS, ...CREATE });

    expect(vm.id).toBe(VM_ID);
    expect(vm.info).toMatchObject({
      id: VM_ID,
      name: "agent-1",
      region: "mkc1",
      state: "running",
    });
    expect(vm.info.size).toEqual({ cpu: 2, memory: 4096, disk: 50 });
    expect(vm.info.urls?.[0]).toMatchObject({
      id: URL_ID,
      isDefault: true,
      status: "ACTIVE",
    });
    expect(vm.info.createdAt).toBeInstanceOf(Date);
    expect(body).toMatchObject({
      name: "agent-1",
      source: { oci_ref: IMAGE },
      region: "mkc1",
      size: { cpu: 2, memory: 4096 },
      auto_pause: { idle_timeout: "5m" },
      environment: { APP_ENV: "sandbox" },
      ports: [3000, 8080],
      http_port: 8080,
      tags: ["agent"],
      networking: "public",
    });
  });

  it("creates from a managed image slug", async () => {
    let body: Record<string, unknown> | undefined;
    api()
      .post("/v2/microvms", (candidate) => {
        body = candidate as Record<string, unknown>;
        return true;
      })
      .reply(201, {
        microvm: rawMicroVM({ source: { microvm_image: "postgres-17" } }),
      });

    const vm = await MicroVM.create({
      ...OPTS,
      name: "agent-1",
      source: { image: "postgres-17" },
      waitUntilRunning: false,
      ingress: false,
      waitUntilEndpoint: false,
    });

    expect(body).toMatchObject({
      source: { microvm_image: "postgres-17" },
      networking: "public",
    });
    expect(body).not.toHaveProperty("region");
    expect(body).not.toHaveProperty("size");
    expect(vm.info.source).toEqual({ image: "postgres-17" });
  });

  it("passes region and size with a managed image", async () => {
    let body: Record<string, unknown> | undefined;
    api()
      .post("/v2/microvms", (candidate) => {
        body = candidate as Record<string, unknown>;
        return true;
      })
      .reply(201, { microvm: rawMicroVM() });

    await MicroVM.create({
      ...OPTS,
      name: "agent-1",
      source: {
        image: "postgres-17",
        region: "mkc1",
        size: { cpu: 2, memory: 4096 },
      },
      waitUntilRunning: false,
      ingress: false,
      waitUntilEndpoint: false,
    });

    expect(body).toMatchObject({
      source: { microvm_image: "postgres-17" },
      region: "mkc1",
      size: { cpu: 2, memory: 4096 },
    });
  });

  it("sends privileged as a top-level create field", async () => {
    let body: Record<string, unknown> | undefined;
    api()
      .post("/v2/microvms", (candidate) => {
        body = candidate as Record<string, unknown>;
        return true;
      })
      .reply(201, { microvm: rawMicroVM() });

    await MicroVM.create({ ...OPTS, ...CREATE, privileged: true });

    expect(body?.privileged).toBe(true);
  });

  it("rejects privileged with a checkpoint source before sending", async () => {
    await expect(
      MicroVM.create({
        ...OPTS,
        name: "agent-1",
        source: { checkpointId: CHECKPOINT_ID },
        privileged: true,
        waitUntilRunning: false,
      })
    ).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it("gets a MicroVM and maps API errors", async () => {
    api().get(`/v2/microvms/${VM_ID}`).reply(200, { microvm: rawMicroVM() });
    expect((await MicroVM.get(VM_ID, OPTS)).name).toBe("agent-1");

    api()
      .get("/v2/microvms/missing")
      .reply(404, { id: "not_found", message: "not found" });
    await expect(MicroVM.get("missing", OPTS)).rejects.toBeInstanceOf(
      MicroVMNotFoundError
    );

    nock(API).get(`/v2/microvms/${VM_ID}`).reply(401, {
      id: "unauthorized",
      message: "bad token",
    });
    await expect(
      MicroVM.get(VM_ID, { token: "wrong-token" })
    ).rejects.toBeInstanceOf(MicroVMAuthenticationError);
  });

  it("paginates MicroVM.list", async () => {
    api()
      .get("/v2/microvms")
      .query({ page: 1, per_page: 2 })
      .reply(200, {
        microvms: [rawMicroVM({ id: VM_ID }), rawMicroVM({ id: VM_ID_2 })],
        meta: { total: 3 },
      });
    api()
      .get("/v2/microvms")
      .query({ page: 2, per_page: 2 })
      .reply(200, {
        microvms: [rawMicroVM({ id: VM_ID_3 })],
        meta: { total: 3 },
      });

    const ids: string[] = [];
    for await (const vm of MicroVM.list({ ...OPTS, perPage: 2 })) {
      ids.push(vm.id);
    }
    expect(ids).toEqual([VM_ID, VM_ID_2, VM_ID_3]);
  });

  it("pauses, resumes, updates, and deletes a MicroVM", async () => {
    const vm = await getVM();
    api()
      .post(`/v2/microvms/${VM_ID}/pause`)
      .reply(200, { microvm: rawMicroVM({ state: "paused" }) });
    await vm.pause();
    expect(vm.state).toBe("paused");

    api()
      .post(`/v2/microvms/${VM_ID}/resume`)
      .reply(200, { microvm: rawMicroVM({ state: "running" }) });
    await vm.resume();
    expect(vm.state).toBe("running");

    let patch: Record<string, unknown> | undefined;
    api()
      .patch(`/v2/microvms/${VM_ID}`, (body) => {
        patch = body as Record<string, unknown>;
        return true;
      })
      .reply(200, { microvm: rawMicroVM({ tags: ["updated"] }) });
    await vm.update({ tags: ["updated"], idleTimeout: "10m" });
    expect(vm.info.tags).toEqual(["updated"]);
    expect(patch).toMatchObject({
      tags: ["updated"],
      auto_pause: { idle_timeout: "10m" },
    });

    api().delete(`/v2/microvms/${VM_ID}`).reply(204);
    await vm.delete();
    expect(vm.state).toBe("terminated");
  });

  it("waits for running and endpoint", async () => {
    const vm = await getVM({ state: "creating", urls: [] });
    api()
      .get(`/v2/microvms/${VM_ID}`)
      .reply(200, { microvm: rawMicroVM({ state: "creating", urls: [] }) });
    api()
      .get(`/v2/microvms/${VM_ID}`)
      .reply(200, { microvm: rawMicroVM() });
    api()
      .get(`/v2/microvms/${VM_ID}`)
      .reply(200, { microvm: rawMicroVM() });

    await vm.waitUntilRunning({ pollIntervalMs: 1 });
    await vm.waitUntilEndpoint({ pollIntervalMs: 1 });
    expect(vm.state).toBe("running");
    expect(vm.endpoint).toBe("vm-1.mkc1.microvm.ondigitalocean.com");
  });

  it("execs argv and shell commands", async () => {
    const vm = await getVM();
    let body: Record<string, unknown> | undefined;
    api()
      .post(`/v2/microvms/${VM_ID}/exec`, (candidate) => {
        body = candidate as Record<string, unknown>;
        return true;
      })
      .reply(200, {
        stdout: "ok\n",
        stderr: "",
        exit_code: 0,
        output_encoding: "utf-8",
        truncated: false,
      });

    const result = await vm.exec(["echo", "ok"], { cwd: "/tmp" });
    expect(result).toMatchObject({ stdout: "ok\n", exitCode: 0 });
    expect(body).toEqual({
      argv: ["echo", "ok"],
      cwd: "/tmp",
      output_encoding: "utf-8",
    });

    api()
      .post(`/v2/microvms/${VM_ID}/exec`, {
        argv: ["/bin/sh", "-lc", "uname -a"],
        output_encoding: "utf-8",
      })
      .reply(200, { stdout: "Linux\n", stderr: "", exit_code: 0 });
    expect((await vm.shell("uname -a")).stdout).toBe("Linux\n");

    await expect(
      vm.exec(["sleep", "1"], { timeoutMs: 120_000 })
    ).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it("writes and reads files", async () => {
    const vm = await getVM();
    api()
      .put(`/v2/microvms/${VM_ID}/files`)
      .query({ path: "/workspace/a.txt", mode: "0644" })
      .reply(200, {});
    await vm.files.write("/workspace/a.txt", "hello", { mode: "0644" });

    api()
      .get(`/v2/microvms/${VM_ID}/files`)
      .query({ path: "/workspace/a.txt" })
      .reply(200, Buffer.from("hello"), {
        "content-type": "application/octet-stream",
      });
    const bytes = await vm.files.read("/workspace/a.txt");
    expect(new TextDecoder().decode(bytes)).toBe("hello");

    await expect(vm.files.write("relative.txt", "x")).rejects.toBeInstanceOf(
      InvalidArgumentError
    );
  });

  it("creates, lists, gets, and deletes checkpoints", async () => {
    const vm = await getVM();
    api()
      .post(`/v2/microvms/${VM_ID}/checkpoints`, { name: "before" })
      .reply(201, { checkpoint: rawCheckpoint({ name: "before" }) });

    const checkpoint = await vm.checkpoint({ name: "before" });
    expect(checkpoint.id).toBe(CHECKPOINT_ID);
    expect(checkpoint.status).toBe("CHECKPOINT_AVAILABLE");

    api().get(`/v2/microvms/checkpoints/${CHECKPOINT_ID}`).reply(200, {
      checkpoint: rawCheckpoint(),
    });
    expect((await Checkpoint.get(CHECKPOINT_ID, OPTS)).id).toBe(CHECKPOINT_ID);

    api()
      .get("/v2/microvms/checkpoints")
      .query({ microvm_id: VM_ID, page: 1, per_page: 10 })
      .reply(200, { checkpoints: [rawCheckpoint()], meta: { total: 1 } });
    const listed = await Checkpoint.list({
      ...OPTS,
      microvmId: VM_ID,
      perPage: 10,
    }).nextItems();
    expect(listed.map((item) => item.id)).toEqual([CHECKPOINT_ID]);

    api().delete(`/v2/microvms/checkpoints/${CHECKPOINT_ID}`).reply(204);
    expect(await Checkpoint.delete(CHECKPOINT_ID, OPTS)).toBe(true);
  });

  it("waits for a checkpoint to become available", async () => {
    const vm = await getVM();
    api()
      .post(`/v2/microvms/${VM_ID}/checkpoints`)
      .reply(201, {
        checkpoint: rawCheckpoint({ status: "CHECKPOINT_CREATING" }),
      });
    api().get(`/v2/microvms/checkpoints/${CHECKPOINT_ID}`).reply(200, {
      checkpoint: rawCheckpoint({ status: "CHECKPOINT_CREATING" }),
    });
    api().get(`/v2/microvms/checkpoints/${CHECKPOINT_ID}`).reply(200, {
      checkpoint: rawCheckpoint(),
    });

    const checkpoint = await vm.checkpoint({ waitUntilAvailable: false });
    await checkpoint.waitUntilAvailable({ pollIntervalMs: 1 });
    expect(checkpoint.status).toBe("CHECKPOINT_AVAILABLE");
  });

  it("reads the image catalog", async () => {
    api().get("/v2/microvms/microvm_image_categories").reply(200, {
      categories: [
        { slug: "databases", name: "Databases", description: "Data stores" },
      ],
    });
    expect(await MicroVMImage.categories(OPTS)).toEqual([
      { slug: "databases", name: "Databases", description: "Data stores" },
    ]);

    api()
      .get("/v2/microvms/microvm_images")
      .query({ category: "databases", per_page: 10 })
      .reply(200, {
        microvm_images: [
          {
            slug: "postgres-17",
            arch: "x86_64",
            version: "17.4-r3",
            details: { name: "PostgreSQL 17", category: "databases" },
            create: {
              defaults: { size: { cpu: 2, memory: 4096 } },
              requirements: {
                min_size: { cpu: 1, memory: 2048 },
                regions: ["mkc1"],
                required_env: [{ name: "POSTGRES_PASSWORD" }],
                privileged: false,
              },
            },
          },
        ],
        meta: { total: 1 },
      });

    const listed = await MicroVMImage.list({
      ...OPTS,
      category: "databases",
      perPage: 10,
    });
    expect(listed.microvmImages[0]?.slug).toBe("postgres-17");

    api()
      .get("/v2/microvms/microvm_images/postgres-17")
      .query({ arch: "x86_64" })
      .reply(200, {
        microvm_image: {
          slug: "postgres-17",
          arch: "x86_64",
          version: "17.4-r3",
          versions: [{ version: "17.4-r3" }],
          details: { name: "PostgreSQL 17", category: "databases" },
          create: {
            defaults: { size: { cpu: 2, memory: 4096 } },
            requirements: {
              min_size: { cpu: 1, memory: 2048 },
              regions: ["mkc1"],
              required_env: [],
              privileged: false,
            },
          },
        },
      });
    const image = await MicroVMImage.get("postgres-17", {
      ...OPTS,
      arch: "x86_64",
    });
    expect(image.versions?.[0]?.version).toBe("17.4-r3");

    await expect(
      MicroVMImage.get("Bad Slug", OPTS)
    ).rejects.toBeInstanceOf(InvalidArgumentError);
  });

  it("maps options and feature flags", async () => {
    api().get("/v2/microvms/options").times(2).reply(200, {
      default_region: "mkc1",
      sizes: [
        {
          cpu: 2,
          memory: 4096,
          disk: 50,
          available: true,
          regions: ["mkc1"],
        },
      ],
      features: [{ name: "exec_pty", enabled: true }],
      account_limits: { max_total_count: 100 },
      resource_pricing: { price_per_vcpu_hour: 0.01 },
    });

    const options = await MicroVM.options(OPTS);
    expect(options.defaultRegion).toBe("mkc1");
    expect(options.sizes[0]).toMatchObject({
      cpu: 2,
      memory: 4096,
      available: true,
    });
    expect(options.accountLimits?.maxTotalCount).toBe(100);

    const client = new MicroVMClient(OPTS);
    await expect(
      client.assertFeature("definitely_not_a_feature")
    ).rejects.toBeInstanceOf(MicroVMFeatureDisabledError);
  });

  it("merges client options with per-call options", async () => {
    const client = new MicroVMClient({ token: "wrong-token" });
    api().get(`/v2/microvms/${VM_ID}`).reply(200, { microvm: rawMicroVM() });

    const vm = await client.get(VM_ID, OPTS);
    expect(vm.id).toBe(VM_ID);
  });

  it("maps metrics and logs", async () => {
    const vm = await getVM();
    api()
      .get("/v2/insights/query/mkc1/prom/api/v1/query_range")
      .query(true)
      .times(12)
      .reply(200, {
        status: "success",
        data: {
          resultType: "matrix",
          result: [
            {
              metric: { resource_urn: "do:microvm:vm-1" },
              values: [
                [100, "2"],
                [200, "4"],
              ],
            },
          ],
        },
      });

    const metrics = await vm.metrics({
      start: 100,
      end: 200,
      step: "1m",
      series: false,
    });
    expect(metrics.summary.cpuPct.max).toBe(4);
    expect(metrics.series).toBeUndefined();

    api()
      .post("/v2/insights/query/mkc1/logs/search")
      .reply(200, {
        data: [
          {
            timestamp: "2026-12-01T00:00:00Z",
            body: "created",
            resource: { urn: "do:microvm:vm-1" },
          },
        ],
      });
    const logs = await vm.logs({
      start: 100,
      end: 200,
      text: "created",
      limit: 10,
    });
    expect(logs[0]).toMatchObject({
      timestamp: "2026-12-01T00:00:00.000Z",
      body: "created",
      resource_urn: "do:microvm:vm-1",
    });
  });
});

async function getVM(
  overrides: Record<string, unknown> = {}
): Promise<MicroVM> {
  api()
    .get(`/v2/microvms/${VM_ID}`)
    .reply(200, { microvm: rawMicroVM(overrides) });
  return MicroVM.get(VM_ID, OPTS);
}
