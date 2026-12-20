import { useState } from "react";
import { AlertCircle, Download, Globe2 } from "lucide-react";
import {
  buildAuditCsv,
  filterRecordedSources,
  REPORT_LIMIT,
  sourceAuditStatus,
  sourceHost,
  sourceStatusText,
  summarizeRecordedReports,
  type RecordedReport,
  type RecordedSource,
  type ReportPeriod,
  type ReportSort,
  type SourceAuditStatus,
} from "@/lib/admin-audit";

const localDate = new Intl.DateTimeFormat("es-ES", {
  dateStyle: "medium",
  timeStyle: "short",
});
const controlClass =
  "mt-1 min-h-11 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]";

function showDate(date: string | null) {
  if (!date) return "Sin fecha registrada";
  const parsed = Date.parse(date);
  return Number.isFinite(parsed) ? localDate.format(parsed) : "Sin fecha registrada";
}

function saveCsv(name: string, rows: (string | number)[][]) {
  const blob = new Blob([buildAuditCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SourcesAudit({
  sources,
  busy,
  onToggle,
}: {
  sources: RecordedSource[];
  busy: boolean;
  onToggle: (id: string, enabled: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<SourceAuditStatus | "all">("all");
  const filtered = filterRecordedSources(sources, query, status);
  return (
    <section aria-labelledby="audit-sources-heading" className="mb-6">
      <div className="admin-table mb-4">
        <div className="admin-table-heading flex-wrap gap-3">
          <h2 id="audit-sources-heading">Registro de fuentes</h2>
          <button
            type="button"
            className="secondary-button"
            disabled={!filtered.length}
            onClick={() =>
              saveCsv("rumbo-fuentes-registradas.csv", [
                [
                  "Fuente",
                  "Dominio",
                  "Tipo",
                  "Estado",
                  "Actualización registrada",
                  "Elementos registrados",
                  "Fallos registrados",
                ],
                ...filtered.map((source) => [
                  source.name,
                  sourceHost(source.url),
                  source.type,
                  sourceStatusText[sourceAuditStatus(source)],
                  source.last_updated ?? "",
                  source.item_count,
                  source.error_count,
                ]),
              ])
            }
          >
            <Download size={15} aria-hidden="true" /> Exportar vista CSV
          </button>
        </div>
        <div className="grid gap-3 px-5 pt-4 sm:grid-cols-2">
          <label className="block text-xs">
            Buscar fuente
            <input
              type="search"
              className={controlClass}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Nombre, dominio o tipo"
            />
          </label>
          <label className="block text-xs">
            Estado registrado
            <select
              className={controlClass}
              value={status}
              onChange={(e) => setStatus(e.target.value as SourceAuditStatus | "all")}
            >
              <option value="all">Todos</option>
              {Object.entries(sourceStatusText).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="px-5 pt-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
          Resumen de las actualizaciones ya registradas. Cero fallos no confirma que la señal
          funcione ahora; este panel no abre ni comprueba enlaces y el registro no guarda la causa
          de los fallos.
        </p>
        <p className="px-5 py-3 text-xs" role="status">
          {filtered.length} de {sources.length} fuentes
        </p>
      </div>
      {filtered.length ? (
        <div className="source-grid">
          {filtered.map((source) => (
            <article className="source-card" key={source.id}>
              <div>
                <h3 className="min-w-0 break-words">{source.name}</h3>
                <button
                  type="button"
                  className={`source-switch ${source.enabled ? "enabled" : ""}`}
                  aria-label={`${source.enabled ? "Desactivar" : "Activar"} ${source.name}`}
                  disabled={busy}
                  onClick={() => onToggle(source.id, !source.enabled)}
                >
                  {source.enabled ? "Activa" : "Inactiva"}
                </button>
              </div>
              <p>
                {sourceStatusText[sourceAuditStatus(source)]} · {source.type}
              </p>
              <p className="source-url">{source.url}</p>
              {source.note && <p>{source.note}</p>}
              <div className="source-stats">
                <span>{source.item_count} elementos registrados</span>
                <span>{source.error_count} fallos registrados</span>
              </div>
              <small>Actualización: {showDate(source.last_updated)}</small>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <Globe2 size={32} aria-hidden="true" />
          <h3>
            {sources.length ? "No hay fuentes con estos filtros." : "No hay fuentes registradas."}
          </h3>
        </div>
      )}
    </section>
  );
}

export function ReportsAudit({
  reports,
  referenceMs,
  hasMore,
}: {
  reports: RecordedReport[];
  referenceMs: number;
  hasMore: boolean;
}) {
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState<ReportPeriod>("all");
  const [onlyRecurring, setOnlyRecurring] = useState(false);
  const [sort, setSort] = useState<ReportSort>("frequency");
  const rows = summarizeRecordedReports(reports, {
    query,
    period,
    onlyRecurring,
    sort,
    referenceMs,
  });
  const total = rows.reduce((sum, row) => sum + row.count, 0);
  return (
    <section className="admin-table" aria-labelledby="audit-reports-heading">
      <div className="admin-table-heading flex-wrap gap-3">
        <h2 id="audit-reports-heading">Avisos de señal por canal</h2>
        <button
          type="button"
          className="secondary-button"
          disabled={!rows.length}
          onClick={() =>
            saveCsv("rumbo-avisos-agrupados.csv", [
              [
                "Canal",
                "Identificador",
                "Avisos en la vista",
                "Primer aviso UTC",
                "Último aviso UTC",
                "Causa",
                "Ámbito del registro",
              ],
              ...rows.map((row) => [
                row.name,
                row.channel,
                row.count,
                row.earliest,
                row.latest,
                "No registrada",
                hasMore
                  ? `Últimos ${REPORT_LIMIT} avisos disponibles en el panel`
                  : "Registros disponibles en el panel",
              ]),
            ])
          }
        >
          <Download size={15} aria-hidden="true" /> Exportar vista CSV
        </button>
      </div>
      <div className="grid gap-3 px-5 pt-4 sm:grid-cols-3">
        <label className="block text-xs">
          Buscar canal
          <input
            type="search"
            className={controlClass}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Nombre o identificador"
          />
        </label>
        <label className="block text-xs">
          Periodo de los avisos cargados
          <select
            className={controlClass}
            value={period}
            onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
          >
            <option value="all">Todos los cargados</option>
            <option value="24h">Últimas 24 horas</option>
            <option value="7d">Últimos 7 días</option>
            <option value="30d">Últimos 30 días</option>
          </select>
        </label>
        <label className="block text-xs">
          Ordenar por
          <select
            className={controlClass}
            value={sort}
            onChange={(e) => setSort(e.target.value as ReportSort)}
          >
            <option value="frequency">Más avisos</option>
            <option value="latest">Aviso más reciente</option>
          </select>
        </label>
      </div>
      <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 px-5 text-xs">
        <input
          type="checkbox"
          checked={onlyRecurring}
          onChange={(e) => setOnlyRecurring(e.target.checked)}
        />
        Solo recurrentes (2 o más avisos en la vista)
      </label>
      <p className="px-5 text-xs leading-relaxed text-[var(--muted-foreground)]">
        {hasMore
          ? `Se muestran los ${REPORT_LIMIT} avisos más recientes, no todo el historial. `
          : ""}
        Son avisos recibidos, no un diagnóstico ni un recuento de personas. El registro no incluye
        la causa.
      </p>
      <p className="px-5 py-3 text-xs" role="status">
        {total} {total === 1 ? "aviso" : "avisos"} en {rows.length}{" "}
        {rows.length === 1 ? "canal" : "canales"}
      </p>
      {rows.length ? (
        rows.map((row) => (
          <article className="channel-row" key={row.channel}>
            <AlertCircle size={18} className="shrink-0" aria-hidden="true" />
            <div>
              <strong className="break-words">{row.name}</strong>
              <small>
                {row.count >= 2 ? "Recurrente" : "Puntual"} · {row.count}{" "}
                {row.count === 1 ? "aviso" : "avisos"}
                {" · "}Último: {showDate(row.latest)}
              </small>
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer">Ver fechas</summary>
                <ul className="mt-2 space-y-1">
                  {row.dates.map((date, index) => (
                    <li key={`${date}-${index}`}>
                      <time dateTime={date}>{showDate(date)}</time>
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          </article>
        ))
      ) : (
        <div className="empty-state">
          <h3>
            {reports.length
              ? "No hay avisos con estos filtros."
              : "No hay avisos de señal registrados."}
          </h3>
        </div>
      )}
    </section>
  );
}
