import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Catalog, Filters, Media } from "./catalog";
import { countryName, languageName, unofficialStream } from "./catalog";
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
    if (kind === "cine") {
      if (tipo === "series") q = q.eq("kind", "series");
      else if (tipo === "movies") q = q.eq("kind", "movie");
      else if (tipo === "animation") q = q.eq("category", "animation");
    } else q = q.eq("kind", kind === "series" ? "series" : "movie");
    if (filters.idioma) q = q.eq("audio", filters.idioma);
    if (filters.categoria && kind !== "cine") q = q.eq("category", filters.categoria);
    const { data, error, count } = await q
      .order("created_at", { ascending: false })
      .range(offset, offset + 23);
    if (error) throw error;
    let items: Media[] = (data ?? []).map((v) => ({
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
    }));
    if (filters.subtitulos === "es")
      items = items.filter((x) => x.subtitles.some((s) => s.language === "spa"));
    if (filters.subtitulos === "audio")
      items = items.filter((x) => x.languages.some((l) => ["spa", "cat"].includes(l)));
    // Canales gratuitos en castellano que emiten cine o series todo el día (solo en la primera página).
    let channels24: Media[] = [];
    if (kind === "cine" && offset === 0) {
      const { data: live, error: liveError } = await db
        .from("channels")
        .select("*,streams(*)")
        .eq("hidden", false)
        .contains("languages", ["spa"])
        .overlaps("categories", tipo ? [tipo] : ["movies", "series", "animation"])
        .order("report_count")
        .order("rank")
        .order("name")
        .limit(300);
      if (liveError) throw liveError;
      channels24 = (live ?? [])
        .map((c) => ({
          ...c,
          streams: (c.streams ?? []).filter((st) => !unofficialStream(st.url)),
        }))
        .filter((c) => c.streams.length)
        .map(channelMedia);
    }
    return {
      items: await resolveSubtitles(items),
      featured: channels24,
      total: filters.subtitulos ? items.length : (count ?? 0),
      countries: [],
      languages: ["spa", "cat", "eng", "zxx"].map((code) => ({ code, name: languageName(code) })),
    };
  }
  let q = db.from("channels").select("*,streams(*)", { count: "exact" }).eq("hidden", false);
  if (filters.pais) q = q.eq("country", filters.pais);
  if (filters.idioma) q = q.contains("languages", [filters.idioma]);
  if (filters.categoria) q = q.contains("categories", [filters.categoria]);
  q = filters.orden === "az" ? q.order("name") : q.order("report_count").order("rank");
  const { data, error, count } = await q.range(offset, offset + 23);
  if (error) throw error;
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
    items: (data ?? []).map(channelMedia),
    featured: (featured ?? []).map(channelMedia),
    total: count ?? 0,
    countries,
    languages: (facets.languages ?? []).map((code) => ({ code, name: languageName(code) })),
  };
}
export async function readMedia(id: string): Promise<Media | null> {
  const db = publicClient();
  const { data: c } = await db.from("channels").select("*,streams(*)").eq("id", id).maybeSingle();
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
