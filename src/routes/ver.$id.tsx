import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Heart, ArrowLeft, Globe2, ChevronRight, Radio, Undo2, X } from "lucide-react";
import { mediaQuery, catalogQuery } from "@/lib/catalog.queries";
import {
  validateFilters,
  pageHead,
  flag,
  languageName,
  categoryName,
  countryName,
  isCreativeCommons,
  type Media,
} from "@/lib/catalog";
import { PlaybackSlot, RetainButton } from "@/components/rumbo/ViewingRoom";
import { hasInternalCandidate } from "@/lib/rumbo-discovery";
import { StationLogo } from "@/components/rumbo/MediaCard";
import { useLibrary } from "@/components/rumbo/Library";
import { WatchlistButton } from "@/components/rumbo/LibraryViews";
import { CatalogError, CatalogSkeleton } from "@/components/rumbo/Catalog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
export const Route = createFileRoute("/ver/$id")({
  validateSearch: validateFilters,
  loaderDeps: ({ search }) => ({ filters: search }),
  loader: async ({ context, params, deps }) => {
    const media = await context.queryClient.ensureQueryData(mediaQuery(params.id));
    if (!media) throw notFound();
    await context.queryClient.ensureQueryData(
      catalogQuery(media.live ? "tv" : media.episodes.length ? "series" : "movie", deps.filters),
    );
    return { title: media.title };
  },
  head: ({ loaderData }) => pageHead(loaderData?.title ?? "Reproducción"),
  pendingComponent: CatalogSkeleton,
  errorComponent: CatalogError,
  notFoundComponent: () => (
    <div className="empty-state">
      <h2>Este contenido no está disponible</h2>
      <Link to="/" className="secondary-button">
        Volver a los canales
      </Link>
    </div>
  ),
  component: Watch,
});
function Watch() {
  const { id } = Route.useParams();
  const filters = Route.useSearch();
  const { data: item } = useSuspenseQuery(mediaQuery(id));
  const { data: catalog } = useSuspenseQuery(
    catalogQuery(item?.live ? "tv" : item?.episodes.length ? "series" : "movie", filters),
  );
  const library = useLibrary();
  const navigate = useNavigate();
  const [skipLibraryWait, setSkipLibraryWait] = useState(false);
  useEffect(() => {
    const timeout = window.setTimeout(() => setSkipLibraryWait(true), 1800);
    return () => window.clearTimeout(timeout);
  }, []);
  const [episode, setEpisode] = useState<{ mediaId: string; index: number } | null>(null);
  const channelCandidates = useMemo(
    () =>
      item?.live
        ? catalog.items.filter((entry) => entry.live && hasInternalCandidate(entry))
        : catalog.items,
    [catalog.items, item?.live],
  );
  const index = channelCandidates.findIndex((entry) => entry.id === id);
  const next =
    index === -1 ? channelCandidates[0] : channelCandidates[(index + 1) % channelCandidates.length];
  const previous =
    index < 0
      ? undefined
      : channelCandidates[(index - 1 + channelCandidates.length) % channelCandidates.length];
  const [recent, setRecent] = useState<{ current: string; previous?: string }>({ current: id });
  useEffect(() => {
    if (!item?.live) return;
    setRecent((seen) => (seen.current === id ? seen : { current: id, previous: seen.current }));
  }, [id, item?.live]);

  const playHistory = library.history.find((entry) => entry.id === id);
  const recentEpisode =
    item?.episodes.findIndex((entry) => entry.id === playHistory?.episodeId) ?? -1;
  const episodeIndex = episode?.mediaId === id ? episode.index : Math.max(0, recentEpisode);
  const activeEpisode = item?.episodes[episodeIndex];
  const playerItem = useMemo(
    () =>
      item && activeEpisode
        ? {
            ...item,
            title: activeEpisode.title,
            streams: [{ url: activeEpisode.video_url, quality: "Auto", priority: 0 }],
            subtitles: item.subtitles.filter(
              (s) =>
                s.episode_id === activeEpisode.id || (!s.episode_id && item.episodes.length === 1),
            ),
          }
        : item,
    [item, activeEpisode],
  );
  const putOn = useCallback(
    (target: string) => {
      if (target !== id) void navigate({ to: "/ver/$id", params: { id: target }, search: filters });
    },
    [id, navigate, filters],
  );
  const onNext = useCallback(() => {
    if (item?.episodes.length)
      setEpisode({ mediaId: id, index: Math.min(episodeIndex + 1, item.episodes.length - 1) });
    else if (next) putOn(next.id);
  }, [id, item, next, putOn, episodeIndex]);
  const onPrevious = useCallback(() => {
    if (previous) putOn(previous.id);
  }, [previous, putOn]);
  const request = useMemo(
    () =>
      playerItem && item
        ? {
            id,
            key: activeEpisode?.id ?? id,
            item: playerItem,
            filters,
            onNext: item.episodes.length
              ? episodeIndex + 1 < item.episodes.length
                ? onNext
                : undefined
              : next?.id && next.id !== id
                ? onNext
                : undefined,
            onPrevious: item.live && previous?.id !== id && previous ? onPrevious : undefined,
          }
        : null,
    [
      id,
      activeEpisode,
      item,
      playerItem,
      filters,
      episodeIndex,
      onNext,
      onPrevious,
      next,
      previous,
    ],
  );
  if (!item || !request) return null;
  return (
    <main className="watch-page">
      <Link to={item.live ? "/" : "/cine"} search={filters} className="back-link">
        <ArrowLeft size={14} /> {item.live ? "Volver a los canales" : "Volver al catálogo"}
      </Link>
      <div className="watch-layout">
        <section>
          {item.live ||
          !item.episodes.length ||
          library.ready ||
          library.loadFailed ||
          skipLibraryWait ? (
            <PlaybackSlot request={request} />
          ) : (
            <div className="rumbo-player-slot" aria-label="Cargando el historial de reproducción" />
          )}
          {item.live && (
            <div className="rumbo-watch-tools">
              <Zapping currentId={id} nearby={channelCandidates} onSelect={putOn} />
              {recent.previous && (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => putOn(recent.previous!)}
                >
                  <Undo2 size={16} aria-hidden="true" /> Canal anterior visto
                </button>
              )}
              {hasInternalCandidate(item) && <RetainButton />}
            </div>
          )}
          <div className="watch-title-row">
            <div>
              <h1>{item.title}</h1>
              <p className="watch-meta">
                {item.live && (
                  <>
                    <span>
                      {flag(item.country)} {countryName(item.country)}
                    </span>
                    <span>·</span>
                  </>
                )}
                <span>Audio: {languageName(item.languages[0] ?? "und")}</span>
                {item.subtitles.some((s) => s.language === "spa") && (
                  <span>· Subtítulos: castellano</span>
                )}
                <span>· {categoryName(item.categories[0] ?? "general")}</span>
              </p>
            </div>
            {item.live ? (
              <button
                className={`secondary-button ${library.favorites.includes(id) ? "favorite-active" : ""}`}
                onClick={() => library.toggleFavorite(id)}
                disabled={!library.ready}
              >
                <Heart size={16} fill={library.favorites.includes(id) ? "currentColor" : "none"} />
                {library.favorites.includes(id) ? "Guardado" : "Favorito"}
              </button>
            ) : (
              <WatchlistButton item={item} />
            )}
          </div>
          {item.live ? (
            <div className="watch-info">
              <Globe2 size={18} />
              <div>
                <h3>La señal original, sin intermediarios</h3>
                <p>
                  Esta emisión pertenece a su titular. Algunos programas pueden estar restringidos
                  por ubicación.
                </p>
              </div>
            </div>
          ) : (
            <div className="license-panel">
              <h3>
                {isCreativeCommons(item.license) ? "CC · Creative Commons" : "DP · Dominio público"}
              </h3>
              <dl>
                <div>
                  <dt>Licencia</dt>
                  <dd>{item.license}</dd>
                </div>
                <div>
                  <dt>Autor</dt>
                  <dd>{item.author}</dd>
                </div>
                <div>
                  <dt>Fuente</dt>
                  <dd>{item.source}</dd>
                </div>
              </dl>
              <p>{item.description}</p>
            </div>
          )}
          <div className="keyboard-note">
            <span>ATAJOS</span>
            <kbd>Espacio</kbd> Pausa <kbd>F</kbd> Pantalla completa <kbd>M</kbd> Silencio{" "}
            {item.live ? (
              <>
                <kbd>↑</kbd>
                <kbd>↓</kbd> Zapping
              </>
            ) : (
              <>
                <kbd>C</kbd> Subtítulos
              </>
            )}
          </div>
        </section>
        <aside className="up-next">
          <div className="up-next-heading">
            <h2>{item.episodes.length ? "Episodios" : "Siguiente"}</h2>
            <span>{item.live ? "EN ABIERTO" : "A TU RITMO"}</span>
          </div>
          {item.episodes.length
            ? item.episodes.map((ep, i) => (
                <button
                  className={`episode-item ${i === episodeIndex ? "active" : ""}`}
                  key={ep.id}
                  aria-current={i === episodeIndex ? "true" : undefined}
                  onClick={() => setEpisode({ mediaId: id, index: i })}
                >
                  <span>
                    T{ep.season} · E{ep.number}
                  </span>
                  <strong>
                    {ep.title}
                    {ep.id === playHistory?.episodeId && playHistory.duration > 0
                      ? playHistory.position / playHistory.duration >= 0.95
                        ? " · Visto"
                        : " · Continuar"
                      : ""}
                  </strong>
                  <ChevronRight size={14} />
                </button>
              ))
            : channelCandidates
                .filter((i) => i.id !== id)
                .slice(0, 12)
                .map((i) => (
                  <Link
                    to="/ver/$id"
                    params={{ id: i.id }}
                    search={filters}
                    key={i.id}
                    className="next-card"
                  >
                    <div className="next-thumbnail">
                      <StationLogo item={i} />
                    </div>
                    <div>
                      <h3>{i.title}</h3>
                      <p>
                        {flag(i.country)} {languageName(i.languages[0] ?? "und")}
                      </p>
                      <small>{categoryName(i.categories[0] ?? "general")}</small>
                    </div>
                  </Link>
                ))}
        </aside>
      </div>
    </main>
  );
}

function Zapping({
  currentId,
  nearby,
  onSelect,
}: {
  currentId: string;
  nearby: Media[];
  onSelect: (id: string) => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const input = search.trim();
  const results = useQuery({
    ...catalogQuery("tv", { buscar: input, aqui: "1" }),
    enabled: open && input.length >= 2,
  });
  const list = (input.length >= 2 ? (results.data?.items ?? []) : nearby)
    .filter(hasInternalCandidate)
    .slice(0, 25);
  useEffect(() => {
    if (panel.current?.open) panel.current.close();
  }, [currentId]);
  return (
    <>
      <button
        ref={opener}
        type="button"
        className="secondary-button"
        aria-haspopup="dialog"
        onClick={() => {
          panel.current?.showModal();
          setOpen(true);
        }}
      >
        <Radio size={16} aria-hidden="true" /> Cambiar de canal
      </button>
      <dialog
        ref={panel}
        className="rumbo-zap-dialog"
        aria-labelledby="rumbo-zap-title"
        onClose={() => {
          setOpen(false);
          setSearch("");
          opener.current?.focus();
        }}
      >
        <header>
          <h2 id="rumbo-zap-title">Cambiar de canal</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Cerrar lista de canales"
            onClick={() => panel.current?.close()}
          >
            <X size={21} aria-hidden="true" />
          </button>
        </header>
        <input
          type="search"
          aria-label="Buscar un canal para verlo aquí"
          placeholder="Busca un canal"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
        />
        {input.length >= 2 && results.isError ? (
          <p role="status">
            No se ha podido buscar. Puedes borrar el texto para volver a la selección.
          </p>
        ) : input.length >= 2 && results.isPending ? (
          <p role="status">Buscando canales…</p>
        ) : list.length === 0 ? (
          <p role="status">No hay canales compatibles para esta selección.</p>
        ) : (
          <ul role="list">
            {list.map((channel) => (
              <li key={channel.id}>
                <button
                  className="secondary-button"
                  type="button"
                  aria-current={currentId === channel.id ? "true" : undefined}
                  onClick={() => {
                    panel.current?.close();
                    onSelect(channel.id);
                  }}
                >
                  <span aria-hidden="true">{flag(channel.country)}</span> {channel.title}
                  {currentId === channel.id ? " · En pantalla" : ""}
                </button>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </>
  );
}
