import nock from "nock";

export const API = "https://api.digitalocean.com";
export const TOKEN = "test-token";
export const OPTS = { token: TOKEN };

export const VM_ID = "00000000-0000-4000-8000-000000000001";
export const VM_ID_2 = "00000000-0000-4000-8000-000000000004";
export const VM_ID_3 = "00000000-0000-4000-8000-000000000005";
export const URL_ID = "00000000-0000-4000-8000-000000000002";
export const CHECKPOINT_ID = "00000000-0000-4000-8000-000000000003";

export function rawMicroVM(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: VM_ID,
    name: "agent-1",
    region: "mkc1",
    state: "running",
    size: { cpu: 2, memory: 4096, disk: 50 },
    ports: [8080],
    urls: [
      {
        id: URL_ID,
        hostname: "vm-1.mkc1.microvm.ondigitalocean.com",
        port: 8080,
        default: true,
        status: "ACTIVE",
      },
    ],
    created_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

export function rawCheckpoint(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    id: CHECKPOINT_ID,
    status: "CHECKPOINT_AVAILABLE",
    microvm_id: VM_ID,
    region: "mkc1",
    ...overrides,
  };
}

export function api(): nock.Scope {
  return nock(API, {
    reqheaders: { authorization: `Bearer ${TOKEN}` },
  });
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
