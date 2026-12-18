import type {
  Logs_filter_expression,
  Logs_log_record,
  Logs_search_request,
} from "../models/index.js";
import type { Connection } from "./config.js";
import { call } from "./errors.js";
import type { LogEntry, LogsOptions } from "./types.js";
import { clamp, toDate, toUrn } from "./utils.js";

/**
 * Builds a public Insights log search for one MicroVM's lifecycle logs.
 * Logs are opt-in; the caller must enable them first.
 */
export function buildLogSearchBody(
  id: string,
  options: LogsOptions
): Logs_search_request {
  const filter: Logs_filter_expression = {
    and: {
      expressions: [
        {
          condition: {
            field: { name: "resource.urn", scope: "FIELD_SCOPE_RESOURCE" },
            operator: "FILTER_OPERATOR_EQ",
            value: { stringValue: toUrn(id) },
          },
        },
      ],
    },
  };
  if (options.text !== undefined && options.text.length > 0) {
    filter.textSearch = { query: options.text };
  }

  return {
    timeRange: {
      from: { absolute: toDate(options.start) },
      to: { absolute: toDate(options.end) },
    },
    filter,
    orderBy: [
      {
        direction: "SORT_DIRECTION_ASC",
        field: { name: "timestamp" },
      },
    ],
    pagination: { limit: clamp(options.limit ?? 100, 1, 1000) },
  };
}

/** Searches one MicroVM's lifecycle logs. */
export async function searchLogsOn(
  conn: Connection,
  region: string,
  body: Logs_search_request
): Promise<LogEntry[]> {
  const res = await call(() =>
    conn.client.v2.insights.query.byRegion(region).logs.search.post(body)
  );
  return (res?.data ?? []).map(toLogEntry);
}

function toLogEntry(record: Logs_log_record): LogEntry {
  const resource = record.resource?.additionalData ?? {};
  const attributes = record.attributes?.additionalData ?? {};
  const urn = firstString(resource.urn, resource["resource.urn"]);
  return {
    ...(record.timestamp === null || record.timestamp === undefined
      ? {}
      : { timestamp: record.timestamp.toISOString() }),
    ...(record.body === null || record.body === undefined
      ? {}
      : { body: record.body }),
    ...(Object.keys(attributes).length === 0 ? {} : { attributes }),
    ...(urn === undefined ? {} : { resource_urn: urn }),
    ...(Object.keys(resource).length === 0 ? {} : { resource }),
    ...(record.severityText === null || record.severityText === undefined
      ? {}
      : { severity_text: record.severityText }),
    ...(record.severityNumber === null ||
    record.severityNumber === undefined
      ? {}
      : { severity_number: record.severityNumber }),
    ...(record.serviceName === null || record.serviceName === undefined
      ? {}
      : { service_name: record.serviceName }),
    ...(record.traceId === null || record.traceId === undefined
      ? {}
      : { trace_id: record.traceId }),
    ...(record.spanId === null || record.spanId === undefined
      ? {}
      : { span_id: record.spanId }),
  };
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}
