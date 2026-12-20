import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Catalog, Filters, Media } from "./catalog";
import { countryName, languageName, unofficialHosts, unofficialStream } from "./catalog";
import { hasInternalCandidate } from "./rumbo-discovery";
import { resolveSubtitles } from "./subtitles.server";
export function publicClient() {
  // Lovable injects SUPABASE_* at runtime; other hosts (e.g. Vercel) only have the
  // public VITE_* values that Vite inlines at build time, so fall back to those.
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] || import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  const url = process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"];
  if (!url || !key) throw new Error("Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY");
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
          h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}
// Only internal native player formats. The regex is a static DB prefilter, never built from input.
const blockedHostPattern = unofficialHosts.map((host) => host.replaceAll(".", "\\.")).join("|");
const internalSourcePattern = String.raw`^https://(?!(?:[a-z0-9-]+\.)*(?:${blockedHostPattern})(?=[:/]))[a-z0-9.-]+(?::[0-9]+)?/[^?#]*\.(?:m3u8|mp4)(?:[?#].*)?$`;
type ChannelRow = Database["public"]["Tables"]["channels"]["Row"] & {
  streams: Database["public"]["Tables"]["streams"]["Row"][];
};
export function channelMedia(c: ChannelRow): Media {
  return {
    id: c.id,
    title: c.name,
    country: c.country,
    languages: c.languages,
    categories: c.categories,
    logo: c.logo ?? "",
    featured: c.featured,
    live: true,
    streams: (c.streams ?? [])
      .sort((a, b) => a.priority - b.priority)
      .map((s) => ({ url: s.url, quality: s.quality, priority: s.priority })),
    year: null,
    license: "",
    author: "",
    source: "",
    description: "",
    subtitles: [],
    episodes: [],
  };
}
// Keep the public paging contract after eligibility filters instead of filtering just the first page.
const pageSize = 24;
async function catalogPage<T>(
  range: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown; count: number | null }>,
  offset: number,
  include?: (row: T) => boolean,
): Promise<{ rows: T[]; total: number }> {
  if (!include) {
    const { data, error, count } = await range(offset, offset + pageSize - 1);
    if (error) throw error;
    return { rows: data ?? [], total: count ?? 0 };
  }
  const rows: T[] = [];
  let eligible = 0;
  let from = 0;
  const batchSize = 200;
  while (true) {
    const { data, error, count } = await range(from, from + batchSize - 1);
    if (error) throw error;
    if (!data?.length) break;
    for (const row of data) {
      if (!include(row)) continue;
      if (eligible >= offset && rows.length < pageSize) rows.push(row);
      eligible++;
    }
    from += data.length;
    if (count != null ? from >= count : data.length < batchSize) break;
  }
  return { rows, total: eligible };
}

export async function readCatalog(kind: string, filters: Filters, offset = 0): Promise<Catalog> {
  const db = publicClient();
  const { data: countryRows } = await db.from("countries").select("*");
  if (kind !== "tv") {
    // "cine" junta películas y series. Su filtro de tipo usa "categoria": movies | series.
    const tipo = kind === "cine" ? filters.categoria : undefined;
    let q = db
      .from("vod_items")
      .select("*,subtitles(*),episodes(*)", { count: "exact" })
      .eq("status", "published");
    if (filters.buscar) {
      for (const term of filters.buscar.split(" ")) {
        q = q.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
      }
    }
    if (kind === "cine") {
      if (tipo === "series") q = q.eq("kind", "series");
      else if (tipo === "movies") q = q.eq("kind", "movie");
      else if (tipo === "animation") q = q.eq("category", "animation");
    } else q = q.eq("kind", kind === "series" ? "series" : "movie");
    if (filters.idioma) q = q.eq("audio", filters.idioma);
    if (filters.categoria && kind !== "cine") q = q.eq("category", filters.categoria);
    const toMedia = (
      v: Database["public"]["Tables"]["vod_items"]["Row"] & {
        subtitles: Media["subtitles"];
        episodes: Media["episodes"];
      },
    ): Media => ({
      id: v.id,
      title: v.title,
      country: "",
      languages: [v.audio],
      categories: [v.category],
      logo: v.poster ?? "",
      live: false,
      featured: false,
      streams: v.video_url ? [{ url: v.video_url, quality: "Auto", priority: 0 }] : [],
      year: v.year,
      license: v.license,
      author: v.author,
      source: v.source,
      description: v.description,
      subtitles: v.subtitles,
      episodes: v.episodes,
    });
    q =
      filters.orden === "az"
        ? q.order("title").order("id")
        : q.order("created_at", { ascending: false }).order("id");
    const page = await catalogPage(
      (from, to) => q.range(from, to),
      offset,
      filters.aqui || filters.subtitulos
        ? (v) => {
            if (
              filters.subtitulos === "es" &&
              !v.subtitles.some((entry) => entry.language === "spa")
            )
              return false;
            if (filters.subtitulos === "audio" && !["spa", "cat", "val"].includes(v.audio))
              return false;
            return !filters.aqui || hasInternalCandidate(toMedia(v));
          }
        : undefined,
    );
    const items = page.rows.map(toMedia);
    // Canales gratuitos en castellano que emiten cine o series todo el día (solo en la primera página).
    let channels24: Media[] = [];
    if (kind === "cine" && offset === 0) {
      let liveQuery = db
        .from("channels")
        .select("*,streams(*)")
        .eq("hidden", false)
        .contains("languages", ["spa"])
        .overlaps("categories", tipo ? [tipo] : ["movies", "series", "animation"])
        .order("report_count")
        .order("rank")
        .order("name");
      if (filters.idioma) liveQuery = liveQuery.contains("languages", [filters.idioma]);
      if (filters.buscar)
        for (const term of filters.buscar.split(" "))
          liveQuery = liveQuery.ilike("name", `%${term}%`);
      const { data: live, error: liveError } = await liveQuery.limit(300);
      if (liveError) throw liveError;
      channels24 = (live ?? [])
        .map((c) => ({
          ...c,
          streams: (c.streams ?? []).filter((st) => !unofficialStream(st.url)),
        }))
        .filter((c) => c.streams.length)
        .map(channelMedia)
        .filter((m) => !filters.aqui || hasInternalCandidate(m));
    }
    return {
      items: await resolveSubtitles(items),
      featured: channels24,
      total: page.total,
      countries: [],
      languages: ["spa", "cat", "eng", "zxx"].map((code) => ({ code, name: languageName(code) })),
    };
  }
  const channelSource = db.from("channels");
  let q = (
    filters.aqui
      ? channelSource
          .select("*,streams!inner(*)", { count: "exact" })
          .filter("streams.url", "imatch", internalSourcePattern)
      : channelSource.select("*,streams(*)", { count: "exact" })
  ).eq("hidden", false);
  if (filters.pais) q = q.eq("country", filters.pais);
  if (filters.idioma) q = q.contains("languages", [filters.idioma]);
  if (filters.categoria) q = q.contains("categories", [filters.categoria]);
  if (filters.buscar)
    for (const term of filters.buscar.split(" ")) q = q.ilike("name", `%${term}%`);
  q =
    filters.orden === "az"
      ? q.order("name").order("id")
      : q.order("report_count").order("rank").order("id");
  const page = await catalogPage<ChannelRow>((from, to) => q.range(from, to), offset);
  const { data: stats, error: statsError } = await db.rpc("catalog_facets", {
    selected_country: filters.pais ?? "",
  });
  if (statsError) throw statsError;
  const facets = stats as unknown as {
    countries: { code: string; count: number }[];
    languages: string[];
  };
  const countries = (facets.countries ?? [])
    .map((c) => {
      const row = countryRows?.find((r) => r.code === c.code);
      return {
        code: c.code,
        name: row?.name ?? countryName(c.code),
        flag: row?.flag ?? "",
        continent: row?.continent ?? "Otros",
        count: c.count,
      };
    })
    .sort((a, b) => b.count - a.count);
  const { data: featured } = await db
    .from("channels")
    .select("*,streams(*)")
    .eq("featured", true)
    .eq("hidden", false)
    .order("rank")
    .limit(4);
  return {
    items: page.rows.map(channelMedia).filter((m) => !filters.aqui || hasInternalCandidate(m)),
    featured: (featured ?? []).map(channelMedia),
    total: page.total,
    countries,
    languages: (facets.languages ?? []).map((code) => ({ code, name: languageName(code) })),
  };
}
export async function readMedia(id: string): Promise<Media | null> {
  const db = publicClient();
  const { data: c } = await db
    .from("channels")
    .select("*,streams(*)")
    .eq("id", id)
    .eq("hidden", false)
    .maybeSingle();
  if (c) return channelMedia(c);
  if (!/^[a-f0-9-]{36}$/i.test(id)) return null;
  const { data: v } = await db
    .from("vod_items")
    .select("*,subtitles(*),episodes(*)")
    .eq("id", id)
    .eq("status", "published")
    .maybeSingle();
  if (!v) return null;
  const result: Media = {
    id: v.id,
    title: v.title,
    country: "",
    languages: [v.audio],
    categories: [v.category],
    logo: v.poster ?? "",
    featured: false,
    live: false,
    streams: v.video_url ? [{ url: v.video_url, quality: "Auto", priority: 0 }] : [],
    year: v.year,
    license: v.license,
    author: v.author,
    source: v.source,
    description: v.description,
    subtitles: v.subtitles,
    episodes: v.episodes,
  };
  return (await resolveSubtitles([result]))[0] ?? null;
}
export async function readSavedMedia(ids: string[]): Promise<Media[]> {
  if (!ids.length) return [];
  const db = publicClient();
  const { data: channels, error } = await db
    .from("channels")
    .select("*,streams(*)")
    .in("id", ids.slice(0, 500))
    .eq("hidden", false);
  if (error) throw error;
  const uuidIds = ids.filter((id) => /^[a-f0-9-]{36}$/i.test(id));
  const items = (channels ?? []).map(channelMedia);
  if (uuidIds.length) {
    const { data: vod } = await db
      .from("vod_items")
      .select("*,subtitles(*),episodes(*)")
      .in("id", uuidIds.slice(0, 500))
      .eq("status", "published");
    for (const v of vod ?? []) {
      items.push({
        id: v.id,
        title: v.title,
        country: "",
        languages: [v.audio],
        categories: [v.category],
        logo: v.poster ?? "",
        featured: false,
        live: false,
        streams: v.video_url ? [{ url: v.video_url, quality: "Auto", priority: 0 }] : [],
        year: v.year,
        license: v.license,
        author: v.author,
        source: v.source,
        description: v.description,
        subtitles: v.subtitles,
        episodes: v.episodes,
      });
    }
  }
  return resolveSubtitles(ids.flatMap((id) => items.filter((i) => i.id === id)));
}
