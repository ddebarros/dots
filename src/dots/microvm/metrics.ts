import type { Prom_query_range_response } from "../models/index.js";
import type {
  MetricKey,
  MetricMatrices,
  MetricsOptions,
  MetricsSummary,
  MicroVMInfo,
  MicroVMMetrics,
  PromMatrix,
  PromSeries,
} from "./types.js";
import { microVMUrnMatcher, rateWindow, toUnixSeconds } from "./utils.js";

/**
 * Builds the public metric queries for one MicroVM.
 *
 * Dotted OTel names are accepted by the public Insights API; responses use
 * underscored names. Grouping labels are the stored, underscored labels.
 */
export function buildMetricQueries(
  id: string,
  step: string
): Record<MetricKey, string> {
  const match = microVMUrnMatcher(id);
  const window = rateWindow(step);
  const gauge = (metric: string) =>
    `max by (resource_urn) (${metric}{${match}})`;
  const histogram = (metric: string) =>
    `histogram_quantile(0.5, max by (le) (rate(${metric}_bucket{${match}}[${window}])))`;

  return {
    cpu: gauge("do.microvms.vcpu_usage"),
    memory: gauge("do.microvms.memory_usage"),
    storage: gauge("do.microvms.storage_usage"),
    network: `max by (resource_urn, network_direction) (do.microvms.network_usage{${match}})`,
    state: `max by (resource_urn, microvm_state) (do.microvms.active_vs_paused_time{${match}})`,
    active: gauge("do.microvms.active_time"),
    coldStart: histogram("do.microvms.cold_startup_time"),
    warmStart: histogram("do.microvms.warm_startup_time"),
    pause: histogram("do.microvms.pause_time"),
    timeToPause: histogram("do.microvms.time_to_pause"),
    starts: `(max(increase(do.microvms.warm_startup_time_count{${match}}[${window}])) or vector(0)) + (max(increase(do.microvms.cold_startup_time_count{${match}}[${window}])) or vector(0))`,
    pauses: `max by (resource_urn) (increase(do.microvms.pause_time_count{${match}}[${window}]))`,
  };
}

export function normalizeMetrics(
  matrices: MetricMatrices,
  payload: MicroVMInfo,
  options: MetricsOptions,
  includeSeries: boolean
): MicroVMMetrics {
  const start = toUnixSeconds(options.start);
  const end = toUnixSeconds(options.end);
  const step = options.step ?? "1m";

  const summary: MetricsSummary = {
    cpuPct: {
      avg: average(finiteValues(matrices.cpu)),
      max: maximum(finiteValues(matrices.cpu)),
    },
    memoryBytes: {
      peak: maximum(finiteValues(matrices.memory)),
      limit: memoryLimit(payload),
    },
    storageBytes: {
      peak: maximum(finiteValues(matrices.storage)),
      limit: diskLimit(payload),
    },
    networkBps: {
      receive: latestByLabel(matrices.network, "network_direction", "receive"),
      transmit: latestByLabel(
        matrices.network,
        "network_direction",
        "transmit"
      ),
    },
    activeSeconds: latestByLabel(matrices.state, "microvm_state", "active"),
    pausedSeconds: latestByLabel(matrices.state, "microvm_state", "paused"),
    lifecycle: {
      coldStartP50Seconds: latest(matrices.coldStart),
      warmStartP50Seconds: latest(matrices.warmStart),
      pauseP50Seconds: latest(matrices.pause),
      timeToPauseP50Seconds: latest(matrices.timeToPause),
      starts: latest(matrices.starts),
      pauses: latest(matrices.pauses),
    },
  };

  const result: MicroVMMetrics = {
    id: payload.id ?? "",
    region: payload.region ?? "",
    window: { start, end, step },
    summary,
  };

  const size = payload.size ?? undefined;
  if (size?.cpu != null && size.memory != null) {
    result.size = {
      cpu: size.cpu,
      memoryBytes: size.memory * 1024 * 1024,
      ...(size.disk == null ? {} : { diskBytes: size.disk * 1024 ** 3 }),
    };
  }

  if (includeSeries) {
    result.series = {
      cpu_pct: matrixOf(matrices.cpu),
      memory_bytes: matrixOf(matrices.memory),
      storage_bytes: matrixOf(matrices.storage),
      network_bps: matrixOf(matrices.network),
      active_vs_paused_seconds: matrixOf(matrices.state),
      cold_start_p50_seconds: matrixOf(matrices.coldStart),
      warm_start_p50_seconds: matrixOf(matrices.warmStart),
      pause_p50_seconds: matrixOf(matrices.pause),
      time_to_pause_p50_seconds: matrixOf(matrices.timeToPause),
      starts: matrixOf(matrices.starts),
      pauses: matrixOf(matrices.pauses),
    };
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function matrixOf(matrix: PromMatrix | undefined): PromSeries[] {
  return matrix?.result ?? [];
}

function finiteValues(matrix: PromMatrix | undefined): number[] {
  if (matrix === undefined) return [];
  const values: number[] = [];
  for (const series of matrix.result) {
    for (const [, raw] of series.values) {
      const value = Number(raw);
      if (Number.isFinite(value)) values.push(value);
    }
  }
  return values;
}

function average(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function maximum(values: number[]): number | undefined {
  let result: number | undefined;
  for (const value of values) {
    if (result === undefined || value > result) result = value;
  }
  return result;
}

function latest(matrix: PromMatrix | undefined): number | undefined {
  if (matrix === undefined) return undefined;
  let result: number | undefined;
  for (const series of matrix.result) {
    const last = lastFinite(series);
    if (last === undefined) continue;
    if (result === undefined || last > result) result = last;
  }
  return result;
}

function latestByLabel(
  matrix: PromMatrix | undefined,
  label: string,
  wanted: string
): number | undefined {
  if (matrix === undefined) return undefined;
  let result: number | undefined;
  for (const series of matrix.result) {
    if (series.metric[label] !== wanted) continue;
    const last = lastFinite(series);
    if (last === undefined) continue;
    if (result === undefined || last > result) result = last;
  }
  return result;
}

function lastFinite(series: PromSeries): number | undefined {
  for (let index = series.values.length - 1; index >= 0; index--) {
    const sample = series.values[index];
    if (sample === undefined) continue;
    const value = Number(sample[1]);
    if (Number.isFinite(value)) return value;
  }
  return undefined;
}

function memoryLimit(payload: MicroVMInfo): number | undefined {
  const memory = payload.size?.memory;
  return memory == null ? undefined : memory * 1024 * 1024;
}

function diskLimit(payload: MicroVMInfo): number | undefined {
  const disk = payload.size?.disk;
  return disk == null ? undefined : disk * 1024 ** 3;
}

/** Maps the generated PromQL response to the public matrix shape. */
export function toPromMatrix(
  response: Prom_query_range_response | undefined
): PromMatrix {
  return {
    resultType: "matrix",
    result: (response?.data?.result ?? []).map((sample) => {
      const data = sample.additionalData ?? {};
      const values = Array.isArray(data.values)
        ? data.values.flatMap((value) => {
            if (!Array.isArray(value) || value.length < 2) return [];
            const timestamp = Number(value[0]);
            return Number.isFinite(timestamp)
              ? ([[timestamp, String(value[1])]] as Array<[number, string]>)
              : [];
          })
        : [];
      return {
        metric:
          data.metric !== null &&
          typeof data.metric === "object" &&
          !Array.isArray(data.metric)
            ? Object.fromEntries(
                Object.entries(data.metric as Record<string, unknown>)
                  .filter(([, entry]) => entry !== null && entry !== undefined)
                  .map(([key, entry]) => [key, String(entry)])
              )
            : {},
        values,
      };
    }),
  };
}
