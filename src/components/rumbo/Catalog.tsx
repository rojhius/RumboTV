import { Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import {
  Globe2,
  ChevronDown,
  X,
  SlidersHorizontal,
  Radio,
  Film,
  Clapperboard,
  ArrowRight,
  Heart,
  History,
  RotateCcw,
} from "lucide-react";
import { catalogQuery } from "@/lib/catalog.queries";
import { getCatalog } from "@/lib/catalog.functions";
import { getLibraryMedia } from "@/lib/library.functions";
import { categories, flag, validateFilters, type Filters, type Media } from "@/lib/catalog";
import { DiscoveryPicker, GuidePanel } from "./CatalogDiscovery";
import { MediaCard } from "./MediaCard";
import { useLibrary } from "./Library";
type Kind = "tv" | "cine" | "movie" | "series" | "favorites" | "history";
export function CatalogPage({ kind, filters = {} }: { kind: Kind; filters?: Filters }) {
  const apiKind = kind === "favorites" || kind === "history" ? "tv" : kind;
  const { data } = useSuspenseQuery(catalogQuery(apiKind, filters));
  const library = useLibrary();
  const navigate = useNavigate();
  const [remembered, setRemembered] = useState<Filters | null>(null);
  const activeRequest = useRef("");
  const contextKey = JSON.stringify([kind, filters]);
  activeRequest.current = contextKey;
  const [countriesOpen, setCountriesOpen] = useState(false);
  const [extra, setExtra] = useState<Media[]>([]);
  const [loading, setLoading] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const fetchCatalog = useServerFn(getCatalog);
  const libraryPage = kind === "favorites" || kind === "history";
  const fetchSaved = useServerFn(getLibraryMedia);
  const saved = useQuery({
    queryKey: ["saved-media", kind, library.favorites, library.history],
    queryFn: () =>
      fetchSaved({
        data: { token: library.token, mode: kind === "favorites" ? "favorites" : "history" },
      }),
    enabled: libraryPage && library.ready && !!library.token,
  });
  const route =
    kind === "movie" || kind === "series" || kind === "cine"
      ? "/cine"
      : kind === "favorites"
        ? "/favoritos"
        : kind === "history"
          ? "/historial"
          : "/";
  const title = {
    tv: "Canales TV",
    cine: "Cine y series",
    movie: "Películas",
    series: "Series",
    favorites: "Favoritos",
    history: "Historial",
  }[kind];
  const subtitle = {
    tv: "Sintoniza el mundo. Sin suscripciones, siempre en abierto.",
    cine: "Canales gratuitos que emiten cine, series y anime todo el día, y obras libres para ver cuando quieras.",
    movie: "Historias con licencia libre. El cine también es de todos.",
    series: "Episodios libres, con audio o subtítulos en castellano.",
    favorites: "Tus canales y películas, siempre a mano.",
    history: "Vuelve a lo que estabas viendo.",
  }[kind];
  useEffect(() => {
    setExtra([]);
    setMoreError(false);
    setLoading(false);
  }, [contextKey]);
  const filterStorageKey = `rumbotv:catalog-filters:v1:${kind}`;
  useEffect(() => {
    if (libraryPage) return;
    try {
      // Only display preferences for this browser tab; never retain search text or library data.
      const preference = validateFilters({ ...filters, buscar: undefined });
      const stored = sessionStorage.getItem(filterStorageKey);
      if (Object.keys(preference).length) {
        sessionStorage.setItem(filterStorageKey, JSON.stringify(preference));
        setRemembered(null);
      } else {
        const previous = stored ? validateFilters(JSON.parse(stored)) : null;
        setRemembered(previous && Object.keys(previous).length ? previous : null);
      }
    } catch {
      setRemembered(null);
    }
  }, [contextKey, filterStorageKey, libraryPage]);
  const clearRemembered = () => {
    try {
      sessionStorage.removeItem(filterStorageKey);
    } catch {
      /* Optional display preference. */
    }
    setRemembered(null);
  };
  const filterChange = (updated: Filters) => {
    const cleaned = validateFilters(updated);
    if (!Object.keys(cleaned).length) clearRemembered();
    void navigate({ to: route, search: cleaned });
  };
  const loadMore = async () => {
    if (loading) return;
    const request = contextKey;
    setLoading(true);
    try {
      const next = await fetchCatalog({
        data: { kind: apiKind, filters, offset: data.items.length + extra.length },
      });
      if (request === activeRequest.current) setExtra((prev) => [...prev, ...next.items]);
    } catch {
      if (request === activeRequest.current) setMoreError(true);
    } finally {
      if (request === activeRequest.current) setLoading(false);
    }
  };
  useEffect(() => {
    const el = sentinel.current;
    if (!el || kind === "favorites" || kind === "history" || moreError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((e) => e.isIntersecting) &&
          data.items.length + extra.length < data.total &&
          !loading
        )
          void loadMore();
      },
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [data, extra, loading, moreError, contextKey, libraryPage]);
  const items = libraryPage ? (saved.data ?? []) : [...data.items, ...extra];
  const continuing = libraryPage
    ? items.filter(
        (i) =>
          !i.live &&
          library.history.some(
            (h) => h.id === i.id && h.position > 10 && h.duration - h.position > 15,
          ),
      )
    : [];
  const filterCount = Object.entries(filters).filter(([k, v]) => v && k !== "orden").length;
  const countryChips = [
    { code: "", name: "Todos", count: 0 },
    { code: "ES", name: "España", count: data.countries.find((c) => c.code === "ES")?.count ?? 0 },
    ...data.countries.filter((c) => c.code !== "ES").slice(0, 5),
  ];
  const chip = (key: keyof Filters, value: string) => (previous: Filters) => {
    const next = { ...previous };
    if (value) next[key] = value;
    else delete next[key];
    if (key === "pais") delete next.idioma;
    return next;
  };
  return (
    <main className="catalog-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">
            {kind === "tv"
              ? "LA TELEVISIÓN, EN ABIERTO"
              : libraryPage
                ? "TU BIBLIOTECA"
                : "CULTURA SIN BARRERAS"}
          </div>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <span className="catalog-status">
          <span className="tiny-status" />
          {kind === "tv" ? "Señales en directo" : "Contenido libre"}
        </span>
      </div>
      {!libraryPage && (
        <DiscoveryPicker
          key={kind}
          live={kind === "tv"}
          filters={filters}
          onChange={filterChange}
        />
      )}
      {!libraryPage && remembered && !filterCount && (
        <div className="results-bar">
          <button type="button" className="text-button" onClick={() => filterChange(remembered)}>
            Recuperar últimos filtros
          </button>
          <button type="button" className="text-button" onClick={clearRemembered}>
            Olvidar filtros guardados
          </button>
        </div>
      )}
      {kind === "tv" && !filterCount && data.featured.length > 0 && (
        <section className="featured-section" aria-label="Canales destacados">
          <div className="section-heading">
            <h2>
              <Radio size={17} /> Una buena primera parada
            </h2>
            <span>SELECCIÓN RUMBO</span>
          </div>
          <div className="featured-grid">
            {data.featured.map((item) => (
              <MediaCard key={item.id} item={item} featured />
            ))}
          </div>
        </section>
      )}
      {!libraryPage && (
        <section className="filter-panel" aria-label="Filtros de contenido">
          {kind === "cine" && (
            <div className="filter-row">
              <span className="filter-label">Tipo</span>
              <div className="chip-scroll">
                {[
                  { value: "", label: "Todo" },
                  { value: "movies", label: "Cine" },
                  { value: "series", label: "Series" },
                  { value: "animation", label: "Animación y anime" },
                ].map((t) => (
                  <Link
                    key={t.value}
                    to={route}
                    search={chip("categoria", t.value)}
                    className={`filter-chip ${(filters.categoria ?? "") === t.value ? "selected" : ""}`}
                  >
                    {t.label}
                  </Link>
                ))}
              </div>
            </div>
          )}
          {kind === "tv" && (
            <div className="filter-row">
              <span className="filter-label">
                <Globe2 size={15} /> País
              </span>
              <div className="chip-scroll">
                {countryChips.map((c) => (
                  <Link
                    to={route}
                    search={chip("pais", c.code)}
                    key={c.code}
                    className={`filter-chip ${(!filters.pais && !c.code) || filters.pais === c.code ? "selected" : ""}`}
                  >
                    {c.code && <span>{flag(c.code)}</span>}
                    {c.name}
                  </Link>
                ))}
                {filters.pais && !countryChips.some((c) => c.code === filters.pais) && (
                  <Link to={route} search={filters} className="filter-chip selected">
                    {flag(filters.pais)}{" "}
                    {data.countries.find((c) => c.code === filters.pais)?.name ?? filters.pais}
                  </Link>
                )}
                <button className="filter-chip more-chip" onClick={() => setCountriesOpen(true)}>
                  Más países <ChevronDown size={13} />
                </button>
              </div>
            </div>
          )}
          <div className="filter-row">
            <span className="filter-label">Idioma</span>
            <div className="chip-scroll">
              <Link
                to={route}
                search={chip("idioma", "")}
                className={`filter-chip ${!filters.idioma ? "selected" : ""}`}
              >
                Todos
              </Link>
              {data.languages.map((l) => (
                <Link
                  key={l.code}
                  to={route}
                  search={chip("idioma", l.code)}
                  className={`filter-chip ${filters.idioma === l.code ? "selected" : ""}`}
                >
                  {l.name}
                </Link>
              ))}
            </div>
          </div>
          {kind !== "cine" && (
            <div className="filter-row">
              <span className="filter-label">Categoría</span>
              <div className="chip-scroll">
                <Link
                  to={route}
                  search={chip("categoria", "")}
                  className={`filter-chip ${!filters.categoria ? "selected" : ""}`}
                >
                  Todas
                </Link>
                {categories.map((c) => (
                  <Link
                    key={c.code}
                    to={route}
                    search={chip("categoria", c.code)}
                    className={`filter-chip ${filters.categoria === c.code ? "selected" : ""}`}
                  >
                    {c.name}
                  </Link>
                ))}
              </div>
            </div>
          )}
          {kind !== "tv" && (
            <div className="filter-row">
              <span className="filter-label">Subtítulos</span>
              <div className="chip-scroll">
                {[
                  { value: "", label: "Todos" },
                  { value: "es", label: "Con subtítulos en castellano" },
                  { value: "audio", label: "Audio en castellano o catalán" },
                ].map((s) => (
                  <Link
                    key={s.value}
                    to={route}
                    search={chip("subtitulos", s.value)}
                    className={`filter-chip ${filters.subtitulos === s.value || (!filters.subtitulos && !s.value) ? "selected" : ""}`}
                  >
                    {s.label}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
      {kind === "tv" && <GuidePanel channels={items} filters={filters} />}
      {kind === "cine" && data.featured.length > 0 && (
        <section className="featured-section" aria-label="Canales de cine y series">
          <div className="section-heading">
            <h2>
              <Radio size={17} /> En emisión ahora
            </h2>
            <span>{data.featured.length} CANALES 24 H EN CASTELLANO</span>
          </div>
          <div className="media-grid">
            {data.featured.map((item) => (
              <MediaCard key={item.id} item={item} />
            ))}
          </div>
        </section>
      )}
      {kind === "cine" && (
        <div className="section-heading">
          <h2>
            <Film size={17} /> Para ver cuando quieras
          </h2>
          <span>OBRAS LIBRES</span>
        </div>
      )}
      <div className="results-bar">
        <div>
          <span className="result-number">{libraryPage ? items.length : data.total}</span>{" "}
          {kind === "tv"
            ? "canales disponibles"
            : kind === "cine"
              ? "películas y series libres"
              : kind === "favorites"
                ? "favoritos"
                : kind === "history"
                  ? "contenidos vistos"
                  : "resultados"}
          {filterCount > 0 && (
            <Link to={route} search={{}} className="clear-filters" onClick={clearRemembered}>
              <X size={12} /> Limpiar filtros
            </Link>
          )}
        </div>
        {kind === "history" && items.length > 0 ? (
          <button className="text-button" onClick={library.clearHistory}>
            Borrar historial
          </button>
        ) : (
          !libraryPage && (
            <label className="sort-label">
              <SlidersHorizontal size={14} />
              <span>Orden:</span>
              <select
                aria-label="Ordenar resultados"
                value={filters.orden ?? "recommended"}
                onChange={(e) => {
                  const link = document.getElementById(`sort-${e.target.value}`);
                  link?.click();
                }}
              >
                <option value="recommended">Recomendados</option>
                <option value="az">Nombre A–Z</option>
              </select>
              <Link
                id="sort-az"
                to={route}
                search={chip("orden", "az")}
                className="sr-only"
                tabIndex={-1}
              >
                Ordenar alfabéticamente
              </Link>
              <Link
                id="sort-recommended"
                to={route}
                search={chip("orden", "")}
                className="sr-only"
                tabIndex={-1}
              >
                Ordenar por recomendación
              </Link>
            </label>
          )
        )}
      </div>
      {library.error && libraryPage && <p className="inline-notice">{library.error}</p>}
      {saved.isFetching && libraryPage && <p className="inline-notice">Cargando tu biblioteca…</p>}
      {saved.error && libraryPage && (
        <p className="inline-notice">
          No se ha podido cargar tu biblioteca.{" "}
          <button onClick={() => void saved.refetch()}>Reintentar</button>
        </p>
      )}
      {continuing.length > 0 && (
        <section className="featured-section">
          <div className="section-heading">
            <h2>Seguir viendo</h2>
          </div>
          <div className="media-grid">
            {continuing.map((i) => (
              <div key={i.id}>
                <MediaCard item={i} />
                <progress
                  className="continue-progress"
                  value={library.history.find((h) => h.id === i.id)?.position ?? 0}
                  max={library.history.find((h) => h.id === i.id)?.duration ?? 1}
                />
              </div>
            ))}
          </div>
        </section>
      )}
      {items.length > 0 ? (
        <>
          <div className="media-grid">
            {items.map((item) => (
              <MediaCard key={item.id} item={item} filters={filters} />
            ))}
          </div>
          <div ref={sentinel} className="load-more">
            {loading && <span>Cargando más canales…</span>}
            {moreError && (
              <button
                className="secondary-button"
                onClick={() => {
                  setMoreError(false);
                  void loadMore();
                }}
              >
                <RotateCcw size={14} /> Reintentar
              </button>
            )}
            {!loading && !libraryPage && items.length < data.total && !moreError && (
              <button className="secondary-button" onClick={() => void loadMore()}>
                Ver más <ChevronDown size={14} />
              </button>
            )}
          </div>
          <div className="catalog-end">
            <span />{" "}
            {kind === "tv"
              ? "Tu mundo, a un canal de distancia."
              : "Todo lo que quieres ver, en un mismo lugar."}
            <span />
          </div>
        </>
      ) : (
        <div className="empty-state">
          {kind === "series" || kind === "cine" ? (
            <Clapperboard size={38} />
          ) : kind === "movie" ? (
            <Film size={38} />
          ) : kind === "favorites" ? (
            <Heart size={38} />
          ) : kind === "history" ? (
            <History size={38} />
          ) : (
            <Globe2 size={38} />
          )}
          <h2>
            {kind === "cine"
              ? "Nada libre con estos filtros, de momento."
              : kind === "series"
                ? "Las buenas series necesitan una buena traducción."
                : kind === "movie"
                  ? "El catálogo está en revisión."
                  : kind === "favorites"
                    ? "Tu próxima emisión favorita está ahí fuera."
                    : kind === "history"
                      ? "Todavía no has sintonizado ningún canal."
                      : "No hay canales con estos filtros."}
          </h2>
          <p>
            {kind === "cine"
              ? "Arriba tienes los canales que emiten cine y series ahora mismo."
              : kind === "series"
                ? "Estamos buscando series libres con subtítulos en castellano. Vuelve pronto."
                : kind === "movie"
                  ? "Estamos comprobando las licencias de las primeras películas. Solo publicamos obras verificadas."
                  : kind === "favorites"
                    ? "Pulsa el corazón de una tarjeta para guardarla aquí."
                    : kind === "history"
                      ? "Los canales y las películas que veas aparecerán aquí."
                      : "Prueba otro país, idioma o categoría."}
          </p>
          <Link to="/" search={{}} className="secondary-button">
            {filterCount ? "Limpiar filtros" : "Explorar canales"} <ArrowRight size={15} />
          </Link>
        </div>
      )}
      {countriesOpen && (
        <div className="modal-backdrop" onClick={() => setCountriesOpen(false)}>
          <section
            className="modal country-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Todos los países"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-heading">
              <div>
                <h2>¿Dónde sintonizamos?</h2>
                <p>Emisiones en abierto de todo el mundo.</p>
              </div>
              <button
                className="icon-button"
                aria-label="Cerrar países"
                onClick={() => setCountriesOpen(false)}
              >
                <X size={20} />
              </button>
            </div>
            {[...new Set(data.countries.map((c) => c.continent))].sort().map((continent) => (
              <div className="continent" key={continent}>
                <h3>{continent}</h3>
                <div className="country-grid">
                  {data.countries
                    .filter((c) => c.continent === continent)
                    .map((c) => (
                      <Link
                        to={route}
                        search={chip("pais", c.code)}
                        key={c.code}
                        onClick={() => setCountriesOpen(false)}
                        className="country-option"
                      >
                        <span>{flag(c.code)}</span>
                        <span>{c.name}</span>
                        <small>{c.count}</small>
                      </Link>
                    ))}
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </main>
  );
}
export function CatalogSkeleton() {
  return (
    <div className="catalog-page">
      <div className="skeleton skeleton-heading" />
      <div className="skeleton skeleton-filters" />
      <div className="media-grid">
        {Array.from({ length: 12 }, (_, i) => (
          <div className="skeleton skeleton-card" key={i} />
        ))}
      </div>
    </div>
  );
}
export function CatalogError() {
  return (
    <div className="empty-state">
      <Globe2 size={40} />
      <h2>No hemos podido cargar el catálogo</h2>
      <p>Comprueba tu conexión y vuelve a intentarlo.</p>
      <button className="secondary-button" onClick={() => window.location.reload()}>
        Reintentar
      </button>
    </div>
  );
}
