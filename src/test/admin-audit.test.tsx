import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ReportsAudit, SourcesAudit } from "@/components/rumbo/AdminAudit";
import {
  buildAuditCsv,
  filterRecordedSources,
  sourceAuditStatus,
  sourceHost,
  summarizeRecordedReports,
  type RecordedReport,
  type RecordedSource,
} from "@/lib/admin-audit";

const asOf = Date.parse("2026-12-20T14:00:00Z");
const report = (channel_id: string, created_at: string, name?: string): RecordedReport => ({
  channel_id,
  created_at,
  channels: name ? { name } : null,
});
const sources: RecordedSource[] = [
  {
    id: "1",
    name: "Televisión Ábierta",
    type: "m3u",
    enabled: true,
    error_count: 2,
    item_count: 5,
    country: "ES",
    language: "spa",
    last_updated: null,
    note: "",
    url: "https://tv.example/path?key=a",
  },
  {
    id: "2",
    name: "Archivo",
    type: "archive",
    enabled: true,
    error_count: 0,
    item_count: 7,
    country: null,
    language: null,
    last_updated: "2026-12-01T10:00:00Z",
    note: "",
    url: "https://archive.example/",
  },
  {
    id: "3",
    name: "Pausa",
    type: "json",
    enabled: false,
    error_count: 3,
    item_count: 0,
    country: null,
    language: null,
    last_updated: null,
    note: "",
    url: "https://paused.example/",
  },
  {
    id: "4",
    name: "Pendiente",
    type: "json",
    enabled: true,
    error_count: 0,
    item_count: 0,
    country: null,
    language: null,
    last_updated: null,
    note: "",
    url: "https://pending.example/",
  },
];
const reports = [
  report("a", "2026-12-20T09:00:00Z", "Café TV"),
  report("a", "2026-12-20T10:00:00Z", "Café TV"),
  report("c", "2026-12-18T12:00:00Z", "Canal C"),
  report("b", "2026-12-20T13:00:00Z", "Café TV"),
  report("c", "2026-11-18T12:00:00Z", "Canal C"),
  report("missing", "2026-12-20T11:00:00Z"),
  report("bad", "not-a-date", "Canal Bad"),
  report("future", "2026-12-20T15:00:00Z", "Canal Futuro"),
];

describe("Auditoría de administración de RumboTV", () => {
  it("distingue registro limpio, fallo, fuente pausada y falta de evidencia", () => {
    expect(sources.map(sourceAuditStatus)).toEqual(["errors", "recorded", "paused", "no-record"]);
    expect(filterRecordedSources(sources, "television abierta", "errors")).toEqual([sources[0]]);
    expect(filterRecordedSources(sources, "tv.example", "all")).toEqual([sources[0]]);
    expect(filterRecordedSources(sources, "key=a", "all")).toEqual([]);
    expect(sourceHost("https://tv.example/path?private=value")).toBe("tv.example");
    expect(sourceHost("ftp://ftp.example/signal")).toBe("");
  });

  it("agrupa por identificador, no por nombre, y calcula recurrencia en la ventana", () => {
    const settings = {
      period: "24h",
      referenceMs: asOf,
      query: "cafe tv",
      onlyRecurring: false,
      sort: "frequency",
    } as const;
    const rows = summarizeRecordedReports(reports, settings);
    expect(rows.map((row) => [row.channel, row.count])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
    expect(rows[0]?.dates).toEqual(["2026-12-20T10:00:00.000Z", "2026-12-20T09:00:00.000Z"]);
    expect(summarizeRecordedReports(reports, { ...settings, sort: "latest" })[0]?.channel).toBe(
      "b",
    );
    expect(
      summarizeRecordedReports(reports, { ...settings, onlyRecurring: true }).map(
        (row) => row.channel,
      ),
    ).toEqual(["a"]);
    expect(
      summarizeRecordedReports(reports, {
        ...settings,
        period: "7d",
        query: "canal c",
        onlyRecurring: true,
      }),
    ).toEqual([]);
    expect(
      summarizeRecordedReports(reports, {
        ...settings,
        period: "all",
        query: "canal c",
        onlyRecurring: true,
      })[0]?.count,
    ).toBe(2);
    expect(
      summarizeRecordedReports(reports, { ...settings, query: "" }).map((row) => row.channel),
    ).toEqual(["a", "b", "missing"]);
  });

  it("escapa valores y neutraliza fórmulas en la exportación CSV", () => {
    expect(
      buildAuditCsv([
        ["= fórmula", 'Nombre; "TV"', 7],
        ["  @suma", "-fórmula", 0],
      ]),
    ).toBe('\uFEFF"\'= fórmula";"Nombre; ""TV""";"7"\r\n"\'  @suma";"\'-fórmula";"0"');
  });

  it("permite filtrar fuentes sin llamar al control de activación hasta que se pulsa", () => {
    const toggle = vi.fn();
    render(<SourcesAudit sources={sources} busy={false} onToggle={toggle} />);
    expect(screen.getByText("4 de 4 fuentes")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Estado registrado"), { target: { value: "errors" } });
    expect(screen.getByText("1 de 4 fuentes")).toBeVisible();
    expect(screen.queryByText("Archivo")).not.toBeInTheDocument();
    expect(toggle).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Desactivar Televisión Ábierta" }));
    expect(toggle).toHaveBeenCalledWith("1", false);
  });

  it("distingue muestra y diagnóstico y filtra avisos recurrentes", () => {
    render(<ReportsAudit reports={reports} referenceMs={asOf} hasMore />);
    expect(screen.getByText(/100 avisos más recientes/)).toBeVisible();
    expect(screen.getByText(/registro no incluye la causa/)).toBeVisible();
    expect(screen.getByText("6 avisos en 4 canales")).toBeVisible();
    fireEvent.change(screen.getByLabelText("Periodo de los avisos cargados"), {
      target: { value: "24h" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /Solo recurrentes/ }));
    expect(screen.getByText("2 avisos en 1 canal")).toBeVisible();
    expect(screen.getByText("Café TV")).toBeVisible();
    expect(screen.queryByText("Canal C")).not.toBeInTheDocument();
  });
});
