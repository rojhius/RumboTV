import { Link } from "@tanstack/react-router";
import { Heart, Play } from "lucide-react";
import { useState } from "react";
import type { Media, Filters } from "@/lib/catalog";
import { flag, languageName, categoryName, isCreativeCommons } from "@/lib/catalog";
import { useLibrary } from "./Library";
export function StationLogo({ item }: { item: Media }) {
  const [failed, setFailed] = useState(false);
  return item.logo && !failed ? (
    <img
      src={item.logo}
      alt=""
      width="160"
      height="90"
      loading="lazy"
      onError={() => setFailed(true)}
      className={item.live ? "station-logo" : "poster-image"}
    />
  ) : (
    <span className="station-initials">
      {item.title
        .split(" ")
        .map((x) => x[0])
        .join("")
        .slice(0, 3)}
    </span>
  );
}
export function MediaCard({
  item,
  featured = false,
  filters = {},
}: {
  item: Media;
  featured?: boolean;
  filters?: Filters;
}) {
  const { favorites, toggleFavorite, ready } = useLibrary();
  const [signal, setSignal] = useState(true);
  const check = () => {
    const url = item.streams[0]?.url;
    if (url && item.live && url.includes(".m3u8"))
      fetch(url, { signal: AbortSignal.timeout(6000) })
        .then((r) => {
          if (!r.ok) setSignal(false);
        })
        .catch(() => {});
  };
  return (
    <article
      className={`media-card ${featured ? "featured-card" : ""} ${!signal ? "no-signal" : ""}`}
      onMouseEnter={check}
    >
      <Link
        to="/ver/$id"
        params={{ id: item.id }}
        search={filters}
        className="thumbnail"
        aria-label={`Ver ${item.title}`}
      >
        <StationLogo item={item} />
        {item.live ? (
          <span className="live-badge">
            <i /> EN DIRECTO
          </span>
        ) : (
          <span className="license-badge">{isCreativeCommons(item.license) ? "CC" : "DP"}</span>
        )}
        {featured && <span className="featured-label">DESTACADO</span>}
        <span className="play-overlay">
          <Play size={22} fill="currentColor" />
        </span>
        {item.streams[0]?.quality && (
          <span className="quality-badge">{item.streams[0].quality}</span>
        )}
        {!signal && <span className="no-signal-label">Sin señal</span>}
      </Link>
      <div className="card-details">
        <div className="card-title-row">
          <Link to="/ver/$id" params={{ id: item.id }} search={filters}>
            {item.title}
          </Link>
          <button
            className={`favorite-button ${favorites.includes(item.id) ? "is-favorite" : ""}`}
            aria-label={`${favorites.includes(item.id) ? "Quitar" : "Añadir"} ${item.title} ${favorites.includes(item.id) ? "de" : "a"} favoritos`}
            onClick={() => toggleFavorite(item.id)}
            disabled={!ready}
          >
            <Heart size={16} fill={favorites.includes(item.id) ? "currentColor" : "none"} />
          </button>
        </div>
        <div className="card-meta">
          {item.country && (
            <>
              <span>{flag(item.country)}</span>
              <span>{item.country}</span>
              <span className="meta-dot">·</span>
            </>
          )}
          <span>
            {!item.live ? "Audio: " : ""}
            {languageName(item.languages[0] ?? "und")}
          </span>
          {!item.live && item.subtitles.some((s) => s.language === "spa") && (
            <span> · Sub. castellano</span>
          )}
        </div>
        <div className="card-category">
          {categoryName(item.categories.find((x) => x !== "public") ?? "general")}
          {item.year && ` · ${item.year}`}
        </div>
      </div>
    </article>
  );
}
