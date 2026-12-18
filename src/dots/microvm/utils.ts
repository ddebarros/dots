import { InvalidArgumentError } from "./errors.js";

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted === true) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function toUnixSeconds(value: Date | string | number): number {
  if (value instanceof Date) return Math.floor(value.getTime() / 1000);
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? Math.floor(value > 1e12 ? value / 1000 : value)
      : 0;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : 0;
}

export function toRfc3339(value: Date | string | number): string {
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : value;
  }
  const ms =
    value instanceof Date
      ? value.getTime()
      : value > 1e12
      ? value
      : value * 1000;
  return new Date(ms).toISOString();
}

/** Converts a date input to a `Date`, rejecting invalid values. */
export function toDate(value: Date | string | number): Date {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new InvalidArgumentError("Invalid date");
    }
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new InvalidArgumentError("Invalid date");
    }
    return new Date(value > 1e12 ? value : value * 1000);
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    throw new InvalidArgumentError(`Invalid date: ${value}`);
  }
  return new Date(parsed);
}

const DURATION_PART = /(\d+(?:\.\d+)?)(ms|s|m|h|d)/g;

/** Parses a Prometheus duration such as "1m30s" into seconds. */
export function parsePromDuration(value: string): number {
  let total = 0;
  let consumed = 0;
  for (const match of value.matchAll(DURATION_PART)) {
    const amount = Number(match[1]);
    const unit = match[2];
    const seconds =
      unit === "ms"
        ? amount / 1000
        : unit === "s"
        ? amount
        : unit === "m"
        ? amount * 60
        : unit === "h"
        ? amount * 3600
        : amount * 86400;
    total += seconds;
    consumed += match[0].length;
  }
  if (consumed !== value.length) {
    throw new InvalidArgumentError(`Invalid Prometheus duration: ${value}`);
  }
  return total;
}

export function formatPromDuration(seconds: number): string {
  if (seconds <= 0) return "0s";
  if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

/**
 * `rate()` windows shorter than the step miss sparse lifecycle events, so the
 * window is always at least 5 minutes and at least one step wide.
 */
export function rateWindow(step: string): string {
  const stepSeconds = parsePromDuration(step);
  return formatPromDuration(Math.max(stepSeconds, 300));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function toUrn(id: string): string {
  return `do:microvm:${id}`;
}

/** Validates the slug accepted by the MicroVM image catalog paths. */
export function validateImageSlug(slug: string): void {
  if (!/^[a-z0-9]+([.-][a-z0-9]+)*$/.test(slug) || slug.length > 64) {
    throw new InvalidArgumentError(
      "image slug must be 1-64 lowercase letters, digits, dots, or hyphens"
    );
  }
}

export function microVMUrnMatcher(id: string): string {
  return `resource.urn="${toUrn(id)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')}"`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function jitter(
  baseMs: number,
  random: () => number = Math.random
): number {
  return Math.floor(baseMs * (0.5 + random() * 0.5));
}
