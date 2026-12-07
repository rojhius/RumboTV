import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Heart, ArrowLeft, Globe2, ChevronRight } from "lucide-react";
import { mediaQuery, catalogQuery } from "@/lib/catalog.queries";
import {
  validateFilters,
  pageHead,
  flag,
  languageName,
  categoryName,
  countryName,
  isCreativeCommons,
} from "@/lib/catalog";
import { Player } from "@/components/rumbo/Player";
import { StationLogo } from "@/components/rumbo/MediaCard";
import { useLibrary } from "@/components/rumbo/Library";
import { CatalogError, CatalogSkeleton } from "@/components/rumbo/Catalog";
import { useState } from "react";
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
      <h2>Este contenido no está disponible.</h2>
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
  const [episodeIndex, setEpisodeIndex] = useState(0);
  if (!item) return null;
  const index = catalog.items.findIndex((i) => i.id === id);
  const next = catalog.items[(index + 1) % catalog.items.length];
  const previous = catalog.items[(index - 1 + catalog.items.length) % catalog.items.length];
  const episode = item.episodes[episodeIndex];
  const playerItem = episode
    ? {
        ...item,
        id: item.id,
        title: episode.title,
        streams: [{ url: episode.video_url, quality: "Auto", priority: 0 }],
        subtitles: item.subtitles.filter(
          (s) => s.episode_id === episode.id || (!s.episode_id && item.episodes.length === 1),
        ),
      }
    : item;
  const onNext = () => {
    if (item.episodes.length) {
      setEpisodeIndex((n) => Math.min(n + 1, item.episodes.length - 1));
    } else if (next) void navigate({ to: "/ver/$id", params: { id: next.id }, search: filters });
  };
  return (
    <main className="watch-page">
      <Link to={item.live ? "/" : "/peliculas"} search={filters} className="back-link">
        <ArrowLeft size={14} /> {item.live ? "Volver a los canales" : "Volver al catálogo"}
      </Link>
      <div className="watch-layout">
        <section>
          <Player
            key={episode?.id ?? playerItem.id}
            item={playerItem}
            onNext={
              item.episodes.length
                ? episodeIndex + 1 < item.episodes.length
                  ? onNext
                  : undefined
                : next
                  ? onNext
                  : undefined
            }
            onPrevious={
              previous
                ? () =>
                    void navigate({ to: "/ver/$id", params: { id: previous.id }, search: filters })
                : undefined
            }
          />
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
            <button
              className={`secondary-button ${library.favorites.includes(id) ? "favorite-active" : ""}`}
              onClick={() => library.toggleFavorite(id)}
              disabled={!library.ready}
            >
              <Heart size={16} fill={library.favorites.includes(id) ? "currentColor" : "none"} />
              {library.favorites.includes(id) ? "Guardado" : "Favorito"}
            </button>
          </div>
          {item.live ? (
            <div className="watch-info">
              <Globe2 size={18} />
              <div>
                <h3>La señal original, sin intermediarios.</h3>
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
                  onClick={() => setEpisodeIndex(i)}
                >
                  <span>
                    T{ep.season} · E{ep.number}
                  </span>
                  <strong>{ep.title}</strong>
                  <ChevronRight size={14} />
                </button>
              ))
            : catalog.items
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
