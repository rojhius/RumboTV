import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import {
  allowedChannel,
  normalizeName,
  regionalLanguage,
  spanishSubtitle,
  countryName,
  flag,
} from "./catalog";
import type { Json } from "@/integrations/supabase/types";
import { z } from "zod";
type Channel = {
  id: string;
  name: string;
  country: string;
  categories: string[];
  is_nsfw: boolean;
  closed: string | null;
};
type RawStream = {
  channel: string | null;
  feed: string | null;
  url: string;
  quality: string | null;
  referrer: string | null;
  user_agent: string | null;
};
type Feed = { channel: string; id: string; languages: string[] };
export async function safeSourceFetch(url: string): Promise<Response> {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    /^(localhost|.*\.local|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)/.test(parsed.hostname) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(parsed.hostname)
  )
    throw new Error("La fuente debe ser una dirección HTTPS pública.");
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Fuente no disponible (${response.status})`);
  return response;
}
async function json<T>(url: string): Promise<T> {
  const res = await safeSourceFetch(url);
  return res.json() as Promise<T>;
}
export function parseM3u(text: string) {
  let meta: Record<string, string> | null = null;
  const result: {
    id: string;
    name: string;
    logo: string;
    group: string;
    url: string;
    country: string;
    language: string;
  }[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("#EXTINF")) {
      meta = {};
      for (const match of line.matchAll(/([\w-]+)="([^"]*)"/g))
        meta[match[1] ?? ""] = match[2] ?? "";
      meta["name"] = line.slice(line.lastIndexOf(",") + 1).trim();
    } else if (line.startsWith("https://") && meta) {
      result.push({
        id: meta["tvg-id"] ?? "",
        name: meta["tvg-name"] ?? meta["name"] ?? "",
        logo: meta["tvg-logo"] ?? "",
        group: meta["group-title"] ?? "",
        url: line.trim(),
        country: meta["tvg-country"] ?? "",
        language: meta["tvg-language"] ?? "",
      });
      meta = null;
    }
  }
  return result;
}
const base = "https://iptv-org.github.io/api/";
export async function syncChannels(discover = false) {
  // iptv-org metadata describes streams, not rights: all new channels require human review.
  const blocked = new Set(
    (await json<{ channel: string }[]>(base + "blocklist.json")).map((x) => x.channel),
  );
  const [channels, streams, feeds, logos] = await Promise.all([
    json<Channel[]>(base + "channels.json"),
    json<RawStream[]>(base + "streams.json"),
    json<Feed[]>(base + "feeds.json"),
    json<{ channel: string; url: string; in_use: boolean }[]>(base + "logos.json"),
  ]);
  const excludedIds = [
    ...blocked,
    ...channels
      .filter(
        (c) => c.is_nsfw || c.categories.some((x) => ["xxx", "adult"].includes(x.toLowerCase())),
      )
      .map((c) => c.id),
  ];
  for (let offset = 0; offset < excludedIds.length; offset += 100)
    await db
      .from("channels")
      .update({ hidden: true })
      .in("id", excludedIds.slice(offset, offset + 100));
  const signalLanguages = new Map<string, string[]>();
  const feedsByKey = new Map(feeds.map((f) => [f.channel + "|" + f.id, f.languages]));
  for (const s of streams)
    if (s.channel && s.feed)
      signalLanguages.set(s.url, feedsByKey.get(s.channel + "|" + s.feed) ?? []);
  const sourceStreams = new Map<
    string,
    { url: string; quality: string; priority: number; source: string }[]
  >();
  for (const s of streams) {
    if (
      !s.channel ||
      !s.url.startsWith("https://") ||
      s.url.length > 2000 ||
      s.referrer ||
      s.user_agent ||
      !s.url.includes(".m3u8")
    )
      continue;
    const list = sourceStreams.get(s.channel) ?? [];
    if (!list.some((x) => x.url === s.url))
      list.push({
        url: s.url,
        quality: s.quality ?? "Auto",
        priority: 10000 - (parseInt(s.quality ?? "0") || 0),
        source: "iptv-org",
      });
    sourceStreams.set(s.channel, list);
  }
  const feedLanguages = new Map<string, Set<string>>();
  for (const f of feeds) {
    const langs = feedLanguages.get(f.channel) ?? new Set<string>();
    f.languages.forEach((l) => langs.add(l));
    feedLanguages.set(f.channel, langs);
  }
  const logoMap = new Map<string, string>();
  for (const l of logos) {
    if (l.in_use && !logoMap.has(l.channel)) logoMap.set(l.channel, l.url);
  }
  const byName = new Map(channels.map((c) => [normalizeName(c.name) + "|" + c.country, c]));
  const { data: sources } = await db
    .from("sources")
    .select("*")
    .eq("enabled", true)
    .in("type", ["m3u", "json"]);
  const countryMetadata = await json<{ code: string; name: string }[]>(base + "countries.json");
  let errors = 0;
  for (const source of sources ?? []) {
    try {
      const res = await safeSourceFetch(source.url);
      const sourceText = await res.text();
      const jsonSchema = z.array(
        z.object({
          id: z.string().default(""),
          name: z.string(),
          url: z.string().url(),
          logo: z.string().default(""),
          country: z.string().default(""),
          language: z.string().default(""),
          group: z.string().default(""),
        }),
      );
      let entries =
        source.type === "json" ? jsonSchema.parse(JSON.parse(sourceText)) : parseM3u(sourceText);
      if (source.name === "TDTChannels") {
        const tdt = await json<{
          countries: {
            name: string;
            ambits: {
              name: string;
              channels: {
                name: string;
                epg_id: string;
                logo: string;
                options: { format: string; url: string }[];
              }[];
            }[];
          }[];
        }>("https://www.tdtchannels.com/lists/tv.json");
        entries = tdt.countries.flatMap((c) =>
          c.ambits.flatMap((a) =>
            a.channels.flatMap((ch) =>
              ch.options
                .filter((o) => o.format === "m3u8" && o.url.startsWith("https://"))
                .map((o) => ({
                  id: ch.epg_id,
                  name: ch.name,
                  logo: ch.logo,
                  group: a.name,
                  url: o.url,
                  country: "ES",
                  language: regionalLanguage(ch.name),
                })),
            ),
          ),
        );
      }
      let count = 0;
      for (const e of entries) {
        const country =
          source.country ||
          e.country ||
          countryMetadata.find((c) => normalizeName(c.name) === normalizeName(e.group))?.code ||
          "";
        const channel =
          byName.get(normalizeName(e.name) + "|" + country) ?? channels.find((c) => c.id === e.id);
        if (!channel) {
          if (!country || !e.name || /xxx|adult|nsfw/i.test(e.group)) continue;
          const identifier = e.id || `source-${normalizeName(e.name)}.${country.toLowerCase()}`;
          if (blocked.has(identifier)) continue;
          await db.from("import_queue").upsert(
            {
              identifier,
              title: e.name,
              kind: "channel",
              status: "pending",
              reason: "Comprobar origen oficial y permisos antes de publicar.",
              payload: {
                id: identifier,
                name: e.name,
                country,
                languages: [
                  source.language ||
                    e.language ||
                    (country === "ES" ? regionalLanguage(e.name) : "und"),
                ],
                categories: ["general"],
                logo: e.logo,
                streams: [{ url: e.url, quality: "Auto", priority: 0, source: source.name }],
              },
            },
            { onConflict: "identifier", ignoreDuplicates: true },
          );
          count++;
          continue;
        }
        if (blocked.has(channel.id)) continue;
        const list = sourceStreams.get(channel.id) ?? [];
        if (e.url.length <= 2000 && !list.some((s) => s.url === e.url))
          list.push({ url: e.url, quality: "Auto", priority: 0, source: source.name });
        sourceStreams.set(channel.id, list);
        count++;
      }
      await db
        .from("sources")
        .update({ item_count: count, last_updated: new Date().toISOString(), error_count: 0 })
        .eq("id", source.id);
    } catch {
      errors++;
      await db
        .from("sources")
        .update({ error_count: source.error_count + 1 })
        .eq("id", source.id);
    }
  }
  // Work in database pages; never load the existing catalog into worker memory.
  let updated = 0,
    proposed = 0;
  const candidates = channels.filter(
    (c) =>
      !c.closed &&
      allowedChannel(
        c,
        blocked,
        (sourceStreams.get(c.id) ?? []).map((s) => s.url),
      ),
  );
  const seen = new Set<string>();
  for (let offset = 0; offset < candidates.length; offset += 100) {
    const batch = candidates.slice(offset, offset + 100);
    const { data: existing } = await db
      .from("channels")
      .select("id,name,country,hidden,languages")
      .in(
        "id",
        batch.map((c) => c.id),
      );
    const ids = new Set(existing?.map((c) => c.id));
    const newRows = [];
    for (const c of batch) {
      const key = normalizeName(c.name) + "|" + c.country;
      if (seen.has(key)) continue;
      seen.add(key);
      const signals = (sourceStreams.get(c.id) ?? [])
        .sort((a, b) => a.priority - b.priority)
        .slice(0, 5);
      const langs =
        c.country === "ES"
          ? [regionalLanguage(c.name)]
          : [...(feedLanguages.get(c.id) ?? new Set(["und"]))];
      if (ids.has(c.id) && !discover) {
        const selectedLanguages = existing?.find((e) => e.id === c.id)?.languages ?? [];
        const matchingSignals = signals.filter((s) => {
          const languages = signalLanguages.get(s.url);
          return !languages?.length || languages.some((l) => selectedLanguages.includes(l));
        });
        const { error } = await db.from("streams").upsert(
          matchingSignals.map((s) => ({ ...s, channel_id: c.id })),
          { onConflict: "channel_id,url" },
        );
        if (error) throw error;
        await db.from("channels").update({ updated_at: new Date().toISOString() }).eq("id", c.id);
        updated++;
      } else if (!ids.has(c.id)) {
        newRows.push({
          identifier: c.id,
          title: c.name,
          kind: "channel",
          status: "pending",
          reason: "Comprobar origen y derechos de la emisión.",
          payload: {
            id: c.id,
            name: c.name,
            country: c.country,
            languages: langs,
            categories: c.categories.length ? c.categories : ["general"],
            logo: logoMap.get(c.id) ?? "",
            streams: signals,
          } as unknown as NonNullable<Json>,
        });
        proposed++;
      }
    }
    if (newRows.length) {
      const { error } = await db
        .from("import_queue")
        .upsert(newRows, { onConflict: "identifier", ignoreDuplicates: true });
      if (error) throw error;
    }
  }
  // The blocklist is mandatory even for previously approved channels.
  for (let offset = 0; offset < blocked.size; offset += 100) {
    await db
      .from("channels")
      .update({ hidden: true })
      .in("id", [...blocked].slice(offset, offset + 100));
  }
  await db
    .from("sources")
    .update({
      item_count: candidates.length,
      error_count: errors,
      last_updated: new Date().toISOString(),
    })
    .eq("type", "iptv");
  return { updated, proposed, errors };
}
type ArchiveMeta = {
  metadata: Record<string, unknown>;
  files: { name: string; format?: string; language?: string }[];
};
const str = (v: unknown) => (Array.isArray(v) ? v.join(", ") : typeof v === "string" ? v : "");
export async function importArchive() {
  const { data: activeSources } = await db
    .from("sources")
    .select("id,url")
    .eq("type", "archive")
    .eq("enabled", true);
  if (!activeSources?.length) return { proposed: 0 };
  const q =
    "mediatype:movies AND (language:spa OR language:cat OR language:Spanish OR language:Catalan OR language:Español OR language:Català) AND (licenseurl:*creativecommons.org* OR licenseurl:*publicdomain*)";
  const search = new URL("https://archive.org/advancedsearch.php");
  search.search = new URLSearchParams({
    q,
    output: "json",
    rows: "20",
    sort: "addeddate desc",
    "fl[]": "identifier,title",
  }).toString();
  const results = await json<{ response: { docs: { identifier: string; title: string }[] } }>(
    search.toString(),
  );
  const globalSearch = new URL("https://archive.org/advancedsearch.php");
  globalSearch.search = new URLSearchParams({
    q: 'mediatype:movies AND (licenseurl:*creativecommons.org* OR licenseurl:*publicdomain*) AND (title:"Pioneer One" OR title:series OR title:episodes OR title:episodios)',
    output: "json",
    rows: "10",
    sort: "addeddate desc",
    "fl[]": "identifier,title",
  }).toString();
  const globalResults = await json<{ response: { docs: { identifier: string; title: string }[] } }>(
    globalSearch.toString(),
  );
  const docs = [...results.response.docs, ...globalResults.response.docs];
  let proposed = 0;
  for (const doc of docs) {
    const { data: found } = await db
      .from("import_queue")
      .select("id")
      .eq("identifier", doc.identifier)
      .maybeSingle();
    if (found) continue;
    try {
      const metadata = await json<ArchiveMeta>(
        "https://archive.org/metadata/" + encodeURIComponent(doc.identifier),
      );
      const videos = metadata.files.filter(
        (f) => /\.(mp4|webm|ogv)$/i.test(f.name) && !/thumb|sample|trailer/i.test(f.name),
      );
      const subtitles = metadata.files.filter(
        (f) => /\.(vtt|srt)$/i.test(f.name) && spanishSubtitle(f.name),
      );
      const verifiedSubs = [];
      for (const s of subtitles.slice(0, 3)) {
        const url =
          "https://archive.org/download/" +
          encodeURIComponent(doc.identifier) +
          "/" +
          s.name.split("/").map(encodeURIComponent).join("/");
        const text = await (await safeSourceFetch(url)).text();
        if (/\b(el|la|que|una|los|las|por|pero|está|hola)\b/i.test(text.slice(0, 4000)))
          verifiedSubs.push({ url, language: "spa", label: "Castellano" });
      }
      const audioRaw = str(metadata.metadata["language"]).toLowerCase();
      const audio = /cat|catal/.test(audioRaw)
        ? "cat"
        : /spa|spanish|español/.test(audioRaw)
          ? "spa"
          : "und";
      const kind =
        videos.filter((f) => /(episode|episodio|cap[ií]tulo|ep[._\s-]?\d|s\d+e\d+)/i.test(f.name))
          .length > 1
          ? "series"
          : "movie";
      const license = str(metadata.metadata["licenseurl"]);
      if (!license || !videos.length) continue;
      const urlFor = (name: string) =>
        "https://archive.org/download/" +
        encodeURIComponent(doc.identifier) +
        "/" +
        name.split("/").map(encodeURIComponent).join("/");
      const payload = {
        identifier: doc.identifier,
        title: doc.title,
        kind,
        year: parseInt(str(metadata.metadata["year"])) || null,
        audio,
        license,
        author: str(metadata.metadata["creator"]),
        source: "Internet Archive · " + doc.identifier,
        poster: "https://archive.org/services/img/" + encodeURIComponent(doc.identifier),
        description: str(metadata.metadata["description"])
          .replace(/<[^>]*>/g, "")
          .slice(0, 2000),
        video_url: urlFor(videos[0]?.name ?? ""),
        subtitles: verifiedSubs,
        episodes:
          kind === "series"
            ? videos.map((f, i) => ({
                title: `Episodio ${i + 1}`,
                season: 1,
                number: i + 1,
                video_url: urlFor(f.name),
              }))
            : [],
      };
      if (!["spa", "cat"].includes(audio) && kind !== "series") continue;
      const status =
        kind === "series" && !["spa", "cat"].includes(audio) && !verifiedSubs.length
          ? "missing_subtitle"
          : "pending";
      const { error } = await db.from("import_queue").insert({
        identifier: doc.identifier,
        title: doc.title,
        kind,
        status,
        payload: payload as NonNullable<Json>,
        reason: "Revisar licencia y confirmar audio y subtítulos.",
      });
      if (error) throw error;
      proposed++;
    } catch {
      continue;
    }
  }
  for (const source of activeSources)
    await db
      .from("sources")
      .update({ last_updated: new Date().toISOString(), item_count: proposed })
      .eq("id", source.id);
  return { proposed };
}
export async function discoverWikidata() {
  const { data: enabled } = await db
    .from("sources")
    .select("id")
    .eq("type", "wikidata")
    .eq("enabled", true);
  if (!enabled?.length) return { proposed: 0 };
  // Commons requires a license and attribution for every uploaded video; proposals remain unpublished.
  const sparql =
    'SELECT ?item ?itemLabel ?video ?authorLabel ?type WHERE { VALUES ?type { wd:Q11424 wd:Q5398426 } ?item wdt:P31 ?type; wdt:P10 ?video. FILTER (?type = wd:Q5398426 || EXISTS { ?item wdt:P364 ?lang. VALUES ?lang { wd:Q1321 wd:Q7026 } }) OPTIONAL { ?item wdt:P57 ?author. } SERVICE wikibase:label { bd:serviceParam wikibase:language "es,ca,en". } } LIMIT 20';
  const endpoint =
    "https://query.wikidata.org/sparql?" + new URLSearchParams({ query: sparql, format: "json" });
  let count = 0;
  try {
    const result = await json<{
      results: {
        bindings: {
          item: { value: string };
          itemLabel: { value: string };
          video: { value: string };
          authorLabel?: { value: string };
          type?: { value: string };
        }[];
      };
    }>(endpoint);
    for (const item of result.results.bindings) {
      const identifier = item.item.value;
      await db.from("import_queue").upsert(
        {
          identifier,
          title: item.itemLabel.value,
          kind: item.type?.value.endsWith("Q5398426") ? "series" : "movie",
          payload: {
            title: item.itemLabel.value,
            video_url: item.video.value,
            author: item.authorLabel?.value ?? "",
            audio: "und",
            license: "",
            source: "Wikimedia Commons",
            subtitles: [],
          },
          reason: "Falta verificar licencia, idioma y pistas TimedText.",
        },
        { onConflict: "identifier", ignoreDuplicates: true },
      );
      count++;
    }
  } catch {
    return { proposed: 0, error: "Wikidata no está disponible ahora." };
  }
  return { proposed: count };
}
export async function runImport(kind: string) {
  if (kind === "channels") return syncChannels();
  if (kind === "discovery") {
    const channels = await syncChannels(true);
    const archive = await importArchive();
    const wikidata = await discoverWikidata();
    return { channels, archive, wikidata };
  }
  return importArchive();
}
