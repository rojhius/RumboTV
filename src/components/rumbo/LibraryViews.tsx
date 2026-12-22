import { useState, type ChangeEvent, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Bookmark, Clock3, Heart } from "lucide-react";
import { getLibraryMedia, getSessionLibraryMedia } from "@/lib/library.functions";
import { classifyProgress, GROUP_CAP, parseRemoteGroups } from "@/lib/personal-library";
import type { Media } from "@/lib/catalog";
import { useLibrary } from "./Library";
import { LibraryTransfer } from "./LibraryTransfer";
import { MediaCard } from "./MediaCard";

function useSaved(mode: "favorites" | "history") {
  const library = useLibrary();
  const fetchSaved = useServerFn(getLibraryMedia);
  const fetchTemporary = useServerFn(getSessionLibraryMedia);
  const knownIds =
    mode === "favorites" ? library.favorites : library.history.map((item) => item.id);
  const query = useQuery({
    queryKey: ["saved-media", mode, library.loadFailed ? "local" : "cloud", [...knownIds].sort()],
    queryFn: async () => {
      if (!library.loadFailed) return fetchSaved({ data: { token: library.token, mode } });
      const chunks = Array.from({ length: Math.ceil(knownIds.length / 100) }, (_, i) =>
        knownIds.slice(i * 100, i * 100 + 100),
      );
      return (await Promise.all(chunks.map((ids) => fetchTemporary({ data: { ids } })))).flat();
    },
    enabled: library.ready && (library.loadFailed || Boolean(library.token)) && knownIds.length > 0,
  });
  const byId = new Map((query.data ?? []).map((item) => [item.id, item]));
  return {
    ...query,
    items: knownIds.flatMap((id) => {
      const match = byId.get(id);
      return match ? [match] : [];
    }),
  };
}

function LibraryFrame({ kind, children }: { kind: "remote" | "watchlist"; children: ReactNode }) {
  const library = useLibrary();
  const remote = kind === "remote";
  return (
    <main className="catalog-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">TU BIBLIOTECA</div>
          <h1>{remote ? "Mi mando" : "Mi lista"}</h1>
          <p>
            {remote
              ? "Ordena tus favoritos y reúne las señales que más ves en tus propios grupos."
              : "Lo que quieres ver, lo que has empezado y lo que ya has terminado."}
          </p>
        </div>
      </div>
      <nav className="chip-scroll" aria-label="Tu biblioteca">
        <Link to="/favoritos" className={`filter-chip ${remote ? "selected" : ""}`}>
          <Heart size={14} /> Mi mando
        </Link>
        <Link to="/historial" className={`filter-chip ${!remote ? "selected" : ""}`}>
          <Bookmark size={14} /> Mi lista
        </Link>
      </nav>
      {library.error && (
        <p className="inline-notice" role="status">
          {library.error}
        </p>
      )}
      {library.loadFailed && (
        <button
          className="filter-chip"
          onClick={library.retryLoad}
          title="Consultar biblioteca remota sin borrar la local"
        >
          Reintentar conexión
        </button>
      )}
      {!library.loadFailed && library.localAvailable && (
        <button className="filter-chip" onClick={library.openLocal}>
          Volver a biblioteca de este dispositivo
        </button>
      )}
      {!library.ready ? (
        <p className="inline-notice" role="status">
          Cargando tu biblioteca…
        </p>
      ) : (
        <>
          <LibraryTransfer />
          {children}
        </>
      )}
    </main>
  );
}

export function WatchlistButton({ item }: { item: Pick<Media, "id" | "live"> }) {
  const library = useLibrary();
  if (item.live) return null;
  const saved = library.favorites.includes(item.id);
  const started =
    classifyProgress(library.history.find((entry) => entry.id === item.id)) !== "pending";
  return (
    <button
      type="button"
      className={`filter-chip ${saved ? "selected" : ""}`}
      aria-pressed={saved}
      title="Comparte el guardado con Favoritos"
      disabled={!library.ready}
      onClick={() => library.toggleFavorite(item.id)}
    >
      <Bookmark size={14} fill={saved ? "currentColor" : "none"} />
      {saved ? "Quitar de guardados" : started ? "Guardar en Mi lista" : "Guardar para ver"}
    </button>
  );
}

function Empty({ title, body, films = false }: { title: string; body: string; films?: boolean }) {
  return (
    <div className="empty-state">
      <Bookmark size={25} aria-hidden />
      <h2>{title}</h2>
      <p>{body}</p>
      <Link to={films ? "/cine" : "/"} search={{}} className="filter-chip">
        {films ? "Explorar cine y series" : "Explorar canales"}
      </Link>
    </div>
  );
}

export function RemoteLibrary() {
  const library = useLibrary();
  const query = useSaved("favorites");
  const [groupId, setGroupId] = useState("");
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [message, setMessage] = useState("");
  const group = library.groups.find((entry) => entry.id === groupId);
  const items = query.items.filter((item) => !group || group.items.includes(item.id));
  const pending = library.favorites.length > 0 && query.isPending;
  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      if (file.size > 200_000) throw new Error("Archivo demasiado grande");
      const groups = parseRemoteGroups(await file.text(), library.favorites, () =>
        crypto.randomUUID(),
      );
      library.replaceGroups(groups);
      setGroupId("");
      setRenaming(false);
      setMessage(
        `${groups.length} ${groups.length === 1 ? "grupo recuperado" : "grupos recuperados"} con los favoritos de este dispositivo.`,
      );
    } catch (error) {
      setMessage(
        error instanceof Error && !(error instanceof SyntaxError)
          ? error.message
          : "No se pudo leer el archivo de grupos.",
      );
    }
  };
  const exportGroups = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          {
            format: "rumbo-mi-mando",
            version: 1,
            groups: library.groups.map(({ name, items }) => ({ name, items })),
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "rumbo-mi-mando.json";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <LibraryFrame kind="remote">
      <section className="featured-section" aria-label="Organizar Mi mando">
        <div className="section-heading">
          <h2>Mis grupos</h2>
          <span>MI MANDO</span>
        </div>
        <p className="inline-notice">
          {library.loadFailed && library.localDurable
            ? "Tus grupos y su orden se guardan en este navegador. Puedes descargar una copia para llevarlos a otro dispositivo."
            : "El orden de favoritos se guarda en tu biblioteca. Los grupos se conservan abiertos durante esta sesión; descárgalos si quieres recuperarlos al volver."}
        </p>
        <div className="chip-scroll" aria-label="Elegir grupo">
          <button
            type="button"
            className={`filter-chip ${!group ? "selected" : ""}`}
            onClick={() => {
              setGroupId("");
              setRenaming(false);
            }}
            aria-pressed={!group}
          >
            Todos los favoritos
          </button>
          {library.groups.map((g) => (
            <button
              key={g.id}
              type="button"
              className={`filter-chip ${group?.id === g.id ? "selected" : ""}`}
              aria-pressed={group?.id === g.id}
              onClick={() => {
                setGroupId(g.id);
                setRenaming(false);
              }}
            >
              {g.name} · {g.items.length}
            </button>
          ))}
        </div>
        <form
          className="flex flex-wrap items-center gap-2 py-2"
          onSubmit={(event) => {
            event.preventDefault();
            const success =
              renaming && group ? library.renameGroup(group.id, name) : library.addGroup(name);
            setMessage(
              success
                ? renaming
                  ? "Nombre actualizado"
                  : "Grupo creado"
                : "Usa un nombre nuevo y no vacío.",
            );
            if (success) {
              setName("");
              setRenaming(false);
            }
          }}
        >
          <label className="filter-chip">
            {renaming ? "Nuevo nombre" : "Nombre del grupo"}
            <input
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="min-w-0 w-32 bg-transparent text-foreground"
              placeholder="Ej. Deportes"
            />
          </label>
          <button
            className="filter-chip"
            type="submit"
            disabled={!name.trim() || (!renaming && library.groups.length >= GROUP_CAP)}
          >
            {renaming ? "Guardar nombre" : "Crear grupo"}
          </button>
          {group &&
            (renaming ? (
              <button
                className="filter-chip"
                type="button"
                onClick={() => {
                  setName("");
                  setRenaming(false);
                }}
              >
                Cancelar
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="filter-chip"
                  onClick={() => {
                    setName(group.name);
                    setRenaming(true);
                  }}
                >
                  Renombrar grupo
                </button>
                <button
                  type="button"
                  className="filter-chip"
                  onClick={() => {
                    library.removeGroup(group.id);
                    setGroupId("");
                    setMessage("Grupo eliminado. Tus favoritos siguen guardados.");
                  }}
                >
                  Eliminar grupo
                </button>
              </>
            ))}
        </form>
        <div className="flex flex-wrap items-center gap-2 py-2">
          <button
            type="button"
            className="filter-chip"
            disabled={!library.groups.length}
            onClick={exportGroups}
          >
            Descargar grupos
          </button>
          <label className="filter-chip cursor-pointer focus-within:ring-2 focus-within:ring-primary">
            Importar grupos
            <input
              className="sr-only peer"
              type="file"
              accept=".json,application/json"
              onChange={(event) => void handleFile(event)}
            />
          </label>
          {library.groups.length > 0 && (
            <span className="text-xs text-muted-foreground">
              Importar sustituye los grupos abiertos.
            </span>
          )}
        </div>
        <p role="status" className="text-xs text-muted-foreground">
          {message}
        </p>
      </section>
      {query.isError && (
        <p className="inline-notice">
          No se han podido cargar tus favoritos.{" "}
          <button onClick={() => void query.refetch()}>Reintentar</button>
        </p>
      )}
      {pending ? (
        <p className="inline-notice" role="status">
          Cargando favoritos…
        </p>
      ) : items.length ? (
        <section aria-label={group?.name ?? "Favoritos ordenados"} className="media-grid">
          {items.map((item) => {
            const index = library.favorites.indexOf(item.id);
            return (
              <div key={item.id} className="min-w-0">
                <MediaCard item={item} />
                <div className="flex flex-wrap gap-1 pt-2">
                  {!group && (
                    <>
                      <button
                        className="filter-chip"
                        type="button"
                        aria-label={`Subir ${item.title}`}
                        disabled={index <= 0}
                        onClick={() => library.move(item.id, -1)}
                      >
                        <ArrowUp size={14} />
                      </button>
                      <button
                        className="filter-chip"
                        type="button"
                        aria-label={`Bajar ${item.title}`}
                        disabled={index >= library.favorites.length - 1}
                        onClick={() => library.move(item.id, 1)}
                      >
                        <ArrowDown size={14} />
                      </button>
                    </>
                  )}
                  {library.groups.length > 0 && (
                    <label className="filter-chip">
                      <select
                        className="max-w-40 bg-card"
                        value=""
                        aria-label={`Grupos de ${item.title}`}
                        onChange={(event) => library.toggleGroupItem(event.target.value, item.id)}
                      >
                        <option value="" disabled>
                          Grupos
                        </option>
                        {library.groups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.items.includes(item.id) ? "Quitar de " : "Añadir a "}
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      ) : (
        !query.isError &&
        (group ? (
          <p className="inline-notice">
            Este grupo está vacío. Vuelve a Todos los favoritos y elige «Añadir a {group.name}» en
            el menú de cada tarjeta.
          </p>
        ) : (
          <Empty
            title="Tus favoritos, en tu orden"
            body="Pulsa el corazón de un canal o una película para añadirla a Mi mando."
          />
        ))
      )}
    </LibraryFrame>
  );
}

type WatchCategory = "pending" | "continuing" | "completed" | "live";
const WATCH_TABS: { id: WatchCategory; label: string }[] = [
  { id: "pending", label: "Por ver" },
  { id: "continuing", label: "En curso" },
  { id: "completed", label: "Vistos" },
  { id: "live", label: "Canales recientes" },
];

export function WatchList() {
  const library = useLibrary();
  const saved = useSaved("favorites");
  const recent = useSaved("history");
  const [tab, setTab] = useState<WatchCategory | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const progress = new Map(library.history.map((entry) => [entry.id, entry]));
  const status = (item: Media) => {
    const entry = progress.get(item.id);
    const base = classifyProgress(entry);
    if (base === "completed" && item.episodes.length > 1 && entry?.episodeId) {
      const last = [...item.episodes].sort((a, b) => b.season - a.season || b.number - a.number)[0];
      if (last && entry.episodeId !== last.id) return "continuing";
    }
    return base;
  };
  const groups = {
    pending: saved.items.filter((item) => !item.live && status(item) === "pending"),
    continuing: recent.items.filter((item) => !item.live && status(item) === "continuing"),
    completed: recent.items.filter((item) => !item.live && status(item) === "completed"),
    live: recent.items.filter((item) => item.live),
  };
  const active = tab ?? (groups.continuing.length ? "continuing" : "pending");
  const busy =
    (library.favorites.length > 0 && saved.isPending) ||
    (library.history.length > 0 && recent.isPending);
  const errors = saved.isError || recent.isError;
  return (
    <LibraryFrame kind="watchlist">
      <div className="results-bar">
        <div>
          {groups[active].length} {groups[active].length === 1 ? "título" : "títulos"}
        </div>
        {library.history.length > 0 && !confirmClear && (
          <button className="text-button" onClick={() => setConfirmClear(true)}>
            Borrar historial
          </button>
        )}
        {confirmClear && (
          <div>
            <button
              className="filter-chip"
              onClick={() => {
                library.clearHistory();
                setConfirmClear(false);
              }}
            >
              Confirmar borrado
            </button>
            <button className="filter-chip" onClick={() => setConfirmClear(false)}>
              Cancelar
            </button>
          </div>
        )}
      </div>
      <div className="chip-scroll pb-3" aria-label="Estado de visionado">
        {WATCH_TABS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`filter-chip ${active === p.id ? "selected" : ""}`}
            aria-pressed={active === p.id}
            onClick={() => setTab(p.id)}
          >
            {p.label} · {groups[p.id].length}
          </button>
        ))}
      </div>
      {busy && (
        <p className="inline-notice" role="status">
          Cargando tu lista…
        </p>
      )}
      {errors && (
        <p className="inline-notice">
          No se ha podido cargar toda la lista.{" "}
          <button
            onClick={() => {
              if (saved.isError) void saved.refetch();
              if (recent.isError) void recent.refetch();
            }}
          >
            Reintentar
          </button>
        </p>
      )}
      {groups[active].length ? (
        <section className="media-grid" aria-label={WATCH_TABS.find((p) => p.id === active)?.label}>
          {groups[active].map((item) => {
            const entry = progress.get(item.id);
            const episode = item.episodes.find((e) => e.id === entry?.episodeId);
            return (
              <div key={item.id}>
                <MediaCard item={item} />
                {active === "continuing" && entry && (
                  <div className="pt-2">
                    <small className="flex items-center gap-1 text-muted-foreground">
                      <Clock3 size={13} />{" "}
                      {episode
                        ? `T${episode.season} · E${episode.number}`
                        : "Punto de reproducción guardado"}
                    </small>
                    {entry.duration > 0 && (
                      <progress
                        className="continue-progress"
                        aria-label={`Progreso de ${item.title}`}
                        value={Math.min(entry.position, entry.duration)}
                        max={entry.duration}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ) : (
        !busy &&
        !errors && (
          <Empty
            title={
              active === "pending"
                ? "Tu próxima sesión empieza aquí"
                : active === "continuing"
                  ? "Nada a medias"
                  : active === "completed"
                    ? "Aún no hay títulos terminados"
                    : "Aún no has sintonizado un canal"
            }
            body={
              active === "pending"
                ? "Las películas y series que guardes con el corazón aparecen en Por ver hasta que empieces a verlas."
                : active === "live"
                  ? "Los últimos canales que abras se reúnen aquí."
                  : "Tu progreso aparecerá aquí a medida que veas cine y series."
            }
            films={active !== "live"}
          />
        )
      )}
    </LibraryFrame>
  );
}
