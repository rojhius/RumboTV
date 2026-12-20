import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CalendarPlus, ListVideo, Search, Telescope } from "lucide-react";
import { validateFilters, type Filters, type Media } from "@/lib/catalog";
import {
  guideForChannel,
  hasInternalCandidate,
  importGuide,
  type ImportedGuide,
  programmeCalendar,
  remainingMinutes,
  viewingIntents,
  type GuideProgramme,
  type VerifiedGuide,
} from "@/lib/rumbo-discovery";

// The guide remains empty until specific, reusable listings have been reviewed.
const approvedGuides: Record<string, VerifiedGuide> = {};
const timeLabel = (t: string) =>
  new Intl.DateTimeFormat("es", {
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(t));

function programmeLines(entry: GuideProgramme) {
  return `${entry.title} · ${timeLabel(entry.startsAt)}`;
}

export function GuidePanel({
  channels,
  filters,
  guides = approvedGuides,
}: {
  channels: Media[];
  filters: Filters;
  guides?: Record<string, VerifiedGuide>;
}) {
  const [now, setNow] = useState<number | null>(null);
  const [limit, setLimit] = useState(0);
  const [programSearch, setProgramSearch] = useState("");
  const [imported, setImported] = useState<ImportedGuide | null>(null);
  const [fileStatus, setFileStatus] = useState("");
  const eligibleChannels = channels.filter((item) => item.live && hasInternalCandidate(item));
  useEffect(() => {
    setNow(Date.now());
    const clock = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(clock);
  }, []);
  const rows =
    now === null
      ? []
      : eligibleChannels.flatMap((item) => {
          const guide = guides[item.id] ?? imported ?? undefined;
          const slots = guideForChannel(guide, item.id, now);
          return guide && (slots.current || slots.next) ? [{ item, guide, ...slots }] : [];
        });
  const timed = rows.some(
    ({ current, guide }) =>
      !("imported" in guide) && current && now !== null && remainingMinutes(current, now) !== null,
  );
  const normalize = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const programQuery = normalize(programSearch.trim());
  const shown = rows.filter(({ item, current, next, guide }) => {
    if (
      programQuery &&
      ![item.title, current?.title, next?.title].some(
        (title) => title && normalize(title).includes(programQuery),
      )
    )
      return false;
    if (!limit) return true;
    if ("imported" in guide) return false;
    const minutes = current && now !== null ? remainingMinutes(current, now) : null;
    return minutes !== null && minutes <= limit;
  });
  return (
    <details className="filter-panel">
      <summary className="text-button">
        <ListVideo size={16} aria-hidden="true" /> Ahora y después
      </summary>
      <details>
        <summary>Importar guía local</summary>
        <p>
          Selecciona un JSON con <code>channelId</code>, <code>title</code>, <code>startsAt</code> y{" "}
          <code>endsAt</code> por programa. Usa fechas ISO con zona horaria. Solo se muestra en esta
          página mientras esté abierta.
        </p>
        {eligibleChannels.length > 0 && (
          <p>
            <a
              className="text-button"
              download="plantilla-guia-rumbo.json"
              href={`data:application/json;charset=utf-8,${encodeURIComponent(
                JSON.stringify(
                  {
                    programmes: [],
                    channels: eligibleChannels.map(({ id, title }) => ({ channelId: id, title })),
                  },
                  null,
                  2,
                ),
              )}`}
            >
              Descargar plantilla con los canales de esta selección
            </a>
          </p>
        )}
        <label>
          Archivo de guía (.json){" "}
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              try {
                if (file.size > 512_000) throw new Error("El archivo supera 512 KB.");
                const timestamp = Date.now();
                const parsed = importGuide(
                  await file.text(),
                  new Set(eligibleChannels.map(({ id }) => id)),
                  timestamp,
                );
                setImported(parsed);
                setLimit(0);
                setNow(timestamp);
                setFileStatus(
                  `Guía importada: ${parsed.programmes.length} programas del archivo, sin verificación oficial.`,
                );
              } catch (error) {
                setFileStatus(
                  error instanceof SyntaxError
                    ? "No se pudo leer el JSON."
                    : error instanceof Error
                      ? error.message
                      : "No se pudo leer el archivo.",
                );
              }
            }}
          />
        </label>
        {imported && (
          <button
            className="text-button"
            type="button"
            onClick={() => {
              setImported(null);
              setFileStatus("Guía importada eliminada de esta página.");
            }}
          >
            Quitar guía importada
          </button>
        )}
        {fileStatus && <p role="status">{fileStatus}</p>}
      </details>
      {!rows.length ? (
        <p>
          No hay programación verificada para estos canales. Puedes seguir viendo las señales en el
          reproductor.
        </p>
      ) : (
        <>
          <p>Horas en tu zona horaria. La programación puede cambiar.</p>
          <label className="sort-label">
            Buscar programa o canal en esta guía
            <input
              type="search"
              value={programSearch}
              maxLength={100}
              onChange={(event) => setProgramSearch(event.currentTarget.value)}
            />
          </label>
          {timed && (
            <label className="sort-label">
              <span>Tiempo hasta que acabe</span>{" "}
              <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                <option value="0">Cualquier duración</option>
                <option value="15">Hasta 15 min</option>
                <option value="30">Hasta 30 min</option>
                <option value="60">Hasta 1 hora</option>
              </select>
            </label>
          )}
          {!shown.length && (
            <p>
              {programQuery
                ? "No hay programas que coincidan con esta búsqueda."
                : "No hay programas con ese tiempo restante confirmado."}
            </p>
          )}
          <ul>
            {shown.map(({ item, guide, current, next }) => (
              <li key={item.id}>
                <Link to="/ver/$id" params={{ id: item.id }} search={filters}>
                  {item.title}
                </Link>
                {current ? (
                  <p>Ahora: {programmeLines(current)}</p>
                ) : (
                  <p>No consta qué se emite ahora.</p>
                )}
                {next && <p>Después: {programmeLines(next)}</p>}
                <small>
                  Fuente: {guide.sourceName}
                  {"imported" in guide ? " · Sin verificación oficial" : ""}
                </small>
                {next && (
                  <button
                    className="secondary-button"
                    type="button"
                    onClick={() => {
                      const value = programmeCalendar(
                        guide,
                        next.id,
                        item.id,
                        item.title,
                        Date.now(),
                      );
                      if (!value) {
                        setNow(Date.now());
                        return;
                      }
                      const url = URL.createObjectURL(
                        new Blob([value], { type: "text/calendar;charset=utf-8" }),
                      );
                      const link = document.createElement("a");
                      link.href = url;
                      link.download = "programa-rumbo-tv.ics";
                      document.body.append(link);
                      link.click();
                      link.remove();
                      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
                    }}
                  >
                    <CalendarPlus size={14} aria-hidden="true" /> Añadir al calendario
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}

export function DiscoveryPicker({
  live,
  filters,
  onChange,
}: {
  live: boolean;
  filters: Filters;
  onChange: (filters: Filters) => void;
}) {
  const [search, setSearch] = useState(filters.buscar ?? "");
  useEffect(() => setSearch(filters.buscar ?? ""), [filters.buscar]);
  return (
    <div className="filter-panel">
      <form
        className="filter-row"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          onChange(validateFilters({ ...filters, buscar: search.trim() }));
        }}
      >
        <label className="filter-label" htmlFor="rumbo-catalog-search">
          <Search size={16} /> Buscar
        </label>
        <input
          id="rumbo-catalog-search"
          type="search"
          maxLength={100}
          value={search}
          placeholder={live ? "Nombre del canal" : "Título o palabra clave"}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        <button type="submit" className="secondary-button">
          Buscar
        </button>
      </form>
      <div className="filter-row">
        <span className="filter-label">
          <ListVideo size={16} /> Reproducción
        </span>
        <div className="chip-scroll">
          <button
            type="button"
            aria-pressed={filters.aqui === "1"}
            className={`filter-chip ${filters.aqui ? "selected" : ""}`}
            onClick={() => onChange(validateFilters({ ...filters, aqui: filters.aqui ? "" : "1" }))}
          >
            Se ven aquí
          </button>
        </div>
      </div>
      {filters.aqui && (
        <p className="inline-notice">
          Solo fuentes en formato compatible con el reproductor. La disponibilidad de cada señal se
          comprueba al abrirla y puede variar.
        </p>
      )}
      {live && (
        <div className="filter-row">
          <span className="filter-label">
            <Telescope size={16} /> Qué vemos ahora
          </span>
          <div className="chip-scroll">
            {viewingIntents.map(({ label, code }) => (
              <button
                key={code}
                type="button"
                aria-pressed={filters.categoria === code}
                className={`filter-chip ${filters.categoria === code ? "selected" : ""}`}
                onClick={() =>
                  onChange(
                    validateFilters({
                      ...filters,
                      aqui: "1",
                      categoria: filters.categoria === code ? "" : code,
                    }),
                  )
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
