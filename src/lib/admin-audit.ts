import type { Database } from "@/integrations/supabase/types";

export const REPORT_LIMIT = 100;
export const DAY_MS = 86_400_000;

export type RecordedSource = Database["public"]["Tables"]["sources"]["Row"];
export type RecordedReport = Pick<
  Database["public"]["Tables"]["stream_reports"]["Row"],
  "channel_id" | "created_at"
> & {
  channels: { name: string | null } | null;
};

export type SourceAuditStatus = "paused" | "errors" | "no-record" | "recorded";

export const sourceStatusText: Record<SourceAuditStatus, string> = {
  paused: "Pausada",
  errors: "Con fallos registrados",
  "no-record": "Sin actualización registrada",
  recorded: "Sin fallos registrados",
};

export function sourceAuditStatus(source: RecordedSource): SourceAuditStatus {
  if (!source.enabled) return "paused";
  if (source.error_count > 0) return "errors";
  if (!source.last_updated || !Number.isFinite(Date.parse(source.last_updated))) return "no-record";
  return "recorded";
}

function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es")
    .trim();
}

export function matchesAuditSearch(values: string[], query: string): boolean {
  const clean = normalize(query);
  return !clean || values.some((value) => normalize(value).includes(clean));
}

export function sourceHost(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.hostname : "";
  } catch {
    return "";
  }
}

export function filterRecordedSources(
  sources: RecordedSource[],
  query: string,
  status: SourceAuditStatus | "all",
) {
  return sources.filter(
    (source) =>
      (status === "all" || sourceAuditStatus(source) === status) &&
      matchesAuditSearch([source.name, source.type, sourceHost(source.url)], query),
  );
}

export type ReportPeriod = "all" | "24h" | "7d" | "30d";
export type ReportSort = "latest" | "frequency";

export function summarizeRecordedReports(
  reports: RecordedReport[],
  options: {
    period: ReportPeriod;
    referenceMs: number;
    query: string;
    onlyRecurring: boolean;
    sort: ReportSort;
  },
) {
  const windowMs =
    options.period === "24h"
      ? DAY_MS
      : options.period === "7d"
        ? 7 * DAY_MS
        : options.period === "30d"
          ? 30 * DAY_MS
          : null;
  const byChannel = new Map<
    string,
    {
      channel: string;
      name: string;
      count: number;
      earliest: string;
      latest: string;
      dates: string[];
    }
  >();
  for (const report of reports) {
    const observedMs = Date.parse(report.created_at);
    if (!Number.isFinite(observedMs)) continue;
    if (windowMs !== null && observedMs < options.referenceMs - windowMs) continue;
    if (observedMs > options.referenceMs) continue;
    const channel = report.channel_id;
    const name = report.channels?.name || channel;
    const observed = new Date(observedMs).toISOString();
    const previous = byChannel.get(channel);
    if (!previous) {
      byChannel.set(channel, {
        channel,
        name,
        count: 1,
        earliest: observed,
        latest: observed,
        dates: [observed],
      });
      continue;
    }
    previous.count++;
    previous.dates.push(observed);
    if (observed < previous.earliest) previous.earliest = observed;
    if (observed > previous.latest) previous.latest = observed;
    if (previous.name === previous.channel && name !== channel) previous.name = name;
  }
  for (const row of byChannel.values()) row.dates.sort((a, b) => b.localeCompare(a));
  return [...byChannel.values()]
    .filter(
      (row) =>
        (!options.onlyRecurring || row.count >= 2) &&
        matchesAuditSearch([row.name, row.channel], options.query),
    )
    .sort(
      (a, b) =>
        (options.sort === "frequency" ? b.count - a.count : 0) ||
        b.latest.localeCompare(a.latest) ||
        a.name.localeCompare(b.name, "es") ||
        a.channel.localeCompare(b.channel),
    );
}

export function buildAuditCsv(rows: (string | number)[][]): string {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            const text = String(value);
            // Treat spreadsheet formulas from source names or channel identifiers as text.
            const safe =
              typeof value === "string" && /^[\s\uFEFF]*[=+\-@]/.test(text) ? "'" + text : text;
            return `"${safe.replaceAll('"', '""')}"`;
          })
          .join(";"),
      )
      .join("\r\n")
  );
}
