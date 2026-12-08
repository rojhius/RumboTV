import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import {
  countryName,
  normalizeName,
  regionalLanguage,
  spanishSubtitle,
  unofficialStream,
} from "./catalog";
import { safeSourceFetch } from "./import.server";
import vodSeed from "../../seed/vod.json";

// Catálogo base de RumboTV.
// - Canales: generados desde iptv-org (+ Free-TV) con scripts fuera de la app y guardados en
//   seed/channels.json. Solo señales HTTPS .m3u8 sin cabeceras especiales, sin blocklist ni adultos.
//   Se carga bajo demanda (import dinámico) para no pesar en el resto de peticiones.
// - Películas y series: lista revisada a mano en seed/vod.json. "publish" se publica directamente
//   (licencia CC o dominio público mundial verificada); "review" va a la cola de revisión porque
//   solo consta como dominio público en EE. UU.
type SeedChannel = {
  id: string;
  name: string;
  country: string;
  languages: string[];
  categories: string[];
  logo: string;
  streams: { url: string; quality: string; priority: number; source: string }[];
};
type SeedCountry = { code: string; flag: string; continent: string; name_en: string };
type SeedVod = {
  identifier: string;
  title: string;
  kind?: string;
  year: number | null;
  audio: string;
  category: string;
  license: string;
  author: string;
  description: string;
  episodes?: { identifier: string; title: string }[];
};
type ArchiveMeta = { files?: { name: string; format?: string; size?: string }[] };

const chunk = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, i * size + size),
  );

const countryLabel = (code: string, fallback: string) =>
  code === "UK" ? "Reino Unido" : countryName(code) !== code ? countryName(code) : fallback;

const CHANNEL_SLICE = 1500;

async function loadChannelSeed() {
  return (await import("../../seed/channels.json")).default as unknown as {
    channels: SeedChannel[];
    countries: SeedCountry[];
    hidden?: string[];
  };
}

// Oculta los canales que solo llegaban por retransmisiones no autorizadas y borra esas señales.
async function hideUnofficial(ids: string[]) {
  for (const group of chunk(ids, 100)) {
    const { error } = await db.from("channels").update({ hidden: true }).in("id", group);
    if (error) throw error;
  }
  const { data: rows, error } = await db
    .from("streams")
    .select("id,url")
    .or(
      ["rundle.tv", "tvzamora.com", "onnethn.com", "nxplay.com.br", "boldmss.com"]
        .map((h) => `url.ilike.*${h}*`)
        .join(","),
    );
  if (error) throw error;
  const bad = (rows ?? []).filter((r) => unofficialStream(r.url)).map((r) => r.id);
  for (const group of chunk(bad, 100)) {
    const { error: delError } = await db.from("streams").delete().in("id", group);
    if (delError) throw delError;
  }
}

async function seedCountries(countries: SeedCountry[]) {
  const { error } = await db.from("countries").upsert(
    countries.map((c) => ({
      code: c.code,
      name: countryLabel(c.code, c.name_en),
      flag: c.flag,
      continent: c.continent,
    })),
    { onConflict: "code" },
  );
  if (error) throw error;
}

// Carga una porción de canales. Se hace por partes porque el servidor corta las tareas largas.
async function seedChannelSlice(list: SeedChannel[]) {
  for (const batch of chunk(list, 250)) {
    // "ignoreDuplicates": los canales que ya existen no se tocan (se conservan "featured", "rank"
    // y "hidden"). Así no hace falta consultar antes qué ids existen: esa consulta con cientos de
    // ids generaba direcciones demasiado largas y el servidor la rechazaba.
    const { error } = await db.from("channels").upsert(
      batch.map((c) => ({
        id: c.id,
        name: c.name,
        country: c.country,
        languages: c.languages,
        categories: c.categories,
        logo: c.logo || null,
        rank: c.country === "ES" ? 100 : 1000,
      })),
      { onConflict: "id", ignoreDuplicates: true },
    );
    if (error) throw error;
    const seen = new Set<string>();
    const rows = batch
      .flatMap((c) =>
        c.streams
          .filter(
            (st) =>
              st.url.startsWith("https://") && st.url.length <= 2000 && !unofficialStream(st.url),
          )
          .map((st) => ({ ...st, channel_id: c.id })),
      )
      .filter((r) => {
        const key = r.channel_id + "|" + r.url;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    const { error: streamError } = await db
      .from("streams")
      .upsert(rows, { onConflict: "channel_id,url", ignoreDuplicates: true });
    if (streamError) throw streamError;
  }
  return list.length;
}

// TDTChannels (España, autonómicas y lenguas cooficiales). Se lee en directo porque cambia a menudo.
async function seedTdtChannels() {
  try {
    const tdt = (await (
      await safeSourceFetch("https://www.tdtchannels.com/lists/tv.json")
    ).json()) as {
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
    };
    const spain = tdt.countries.find((c) => /espa/i.test(c.name)) ?? tdt.countries[0];
    if (!spain) return 0;
    const rows = spain.ambits.flatMap((a) =>
      a.channels
        .map((ch) => ({
          ch,
          urls: ch.options
            .filter(
              (o) => o.format === "m3u8" && o.url.startsWith("https://") && o.url.length <= 2000,
            )
            .map((o) => o.url),
          ambit: a.name,
        }))
        .filter((x) => x.urls.length),
    );
    // Si el canal ya existe (por ejemplo, desde iptv-org), se le añaden las señales de TDTChannels
    // en lugar de duplicarlo.
    const { data: spanish } = await db.from("channels").select("id,name").eq("country", "ES");
    const byName = new Map((spanish ?? []).map((c) => [normalizeName(c.name), c.id]));
    let count = 0;
    for (const batch of chunk(rows, 200)) {
      const ids = batch.map(
        ({ ch }) => byName.get(normalizeName(ch.name)) ?? "tdt-" + normalizeName(ch.name) + ".es",
      );
      const { error } = await db.from("channels").upsert(
        batch.map(({ ch, ambit }, i) => ({
          id: ids[i] as string,
          name: ch.name,
          country: "ES",
          languages: [regionalLanguage(ch.name)],
          categories: /deport/i.test(ambit)
            ? ["sports"]
            : /infantil/i.test(ambit)
              ? ["kids"]
              : /informat|noticia/i.test(ambit)
                ? ["news"]
                : ["general"],
          logo: ch.logo || null,
          rank: 50,
        })),
        { onConflict: "id", ignoreDuplicates: true },
      );
      if (error) throw error;
      const { error: streamError } = await db.from("streams").upsert(
        batch.flatMap(({ urls }, i) =>
          urls.slice(0, 3).map((url, p) => ({
            channel_id: ids[i] as string,
            url,
            quality: "Auto",
            priority: p,
            source: "TDTChannels",
          })),
        ),
        { onConflict: "channel_id,url", ignoreDuplicates: true },
      );
      if (streamError) throw streamError;
      count += batch.length;
    }
    return count;
  } catch (error) {
    console.error("TDTChannels no disponible", error);
    return 0;
  }
}

const archiveUrl = (id: string, name: string) =>
  "https://archive.org/download/" +
  encodeURIComponent(id) +
  "/" +
  name.split("/").map(encodeURIComponent).join("/");

async function archiveFiles(identifier: string) {
  const meta = (await (
    await safeSourceFetch("https://archive.org/metadata/" + encodeURIComponent(identifier))
  ).json()) as ArchiveMeta;
  const files = meta.files ?? [];
  const videos = files.filter(
    (f) => /\.(mp4|m4v|webm|ogv)$/i.test(f.name) && !/thumb|sample|trailer|teaser/i.test(f.name),
  );
  // Preferimos MP4 H.264 (compatible con todos los navegadores) y, entre ellos, el de menor tamaño
  // razonable para que arranque rápido.
  const score = (f: { name: string; format?: string }) =>
    (/h\.?264|mpeg4/i.test(f.format ?? "")
      ? 0
      : /\.mp4$/i.test(f.name)
        ? 1
        : /\.webm$/i.test(f.name)
          ? 2
          : 3) *
      1e12 +
    (/512kb|\.ia\.mp4$/i.test(f.name) ? 0 : 1) * 1e11;
  const video = videos.sort((a, b) => score(a) - score(b))[0];
  const subtitles = files
    .filter((f) => /\.(vtt|srt)$/i.test(f.name) && spanishSubtitle(f.name))
    .slice(0, 2)
    .map((f) => ({ url: archiveUrl(identifier, f.name), language: "spa", label: "Castellano" }));
  return { video: video ? archiveUrl(identifier, video.name) : null, subtitles };
}

export async function seedVod(phase: "publish" | "series" | "review") {
  const seed = vodSeed as { publish: SeedVod[]; review: SeedVod[] };
  let published = 0,
    queued = 0;
  const failed: string[] = [];
  for (const item of seed.publish.filter((i) =>
    phase === "series" ? i.kind === "series" : phase === "publish" && i.kind !== "series",
  )) {
    try {
      const kind = item.kind === "series" ? "series" : "movie";
      const first = kind === "series" ? item.episodes?.[0]?.identifier : item.identifier;
      const main = first ? await archiveFiles(first) : { video: null, subtitles: [] };
      if (!main.video) throw new Error("sin vídeo");
      const { data: row, error } = await db
        .from("vod_items")
        .upsert(
          {
            identifier: item.identifier,
            title: item.title,
            kind,
            year: item.year,
            audio: item.audio,
            category: item.category,
            license: item.license,
            author: item.author,
            source: "Internet Archive · archive.org/details/" + (first ?? item.identifier),
            video_url: main.video,
            poster:
              "https://archive.org/services/img/" + encodeURIComponent(first ?? item.identifier),
            description: item.description,
            status: "published",
          },
          { onConflict: "identifier" },
        )
        .select("id")
        .single();
      if (error) throw error;
      if (kind === "series") {
        const episodes = [];
        for (const [i, ep] of (item.episodes ?? []).entries()) {
          const files = i === 0 ? main : await archiveFiles(ep.identifier).catch(() => null);
          if (files?.video)
            episodes.push({
              series_id: row.id,
              title: ep.title,
              season: 1,
              number: episodes.length + 1,
              video_url: files.video,
            });
        }
        await db.from("episodes").delete().eq("series_id", row.id);
        if (episodes.length) {
          const { error: epError } = await db.from("episodes").insert(episodes);
          if (epError) throw epError;
        }
      }
      if (main.subtitles.length) {
        await db.from("subtitles").delete().eq("vod_id", row.id);
        await db.from("subtitles").insert(main.subtitles.map((s) => ({ ...s, vod_id: row.id })));
      }
      published++;
    } catch (error) {
      console.error("No se ha podido cargar", item.identifier, error);
      failed.push(item.title);
    }
  }
  for (const item of phase === "review" ? seed.review : []) {
    try {
      const files = await archiveFiles(item.identifier);
      if (!files.video) throw new Error("sin vídeo");
      const { error } = await db.from("import_queue").upsert(
        {
          identifier: item.identifier,
          title: item.title,
          kind: "movie",
          status: "pending",
          reason: item.description,
          payload: {
            identifier: item.identifier,
            title: item.title,
            kind: "movie",
            year: item.year,
            audio: item.audio,
            license: item.license,
            author: item.author || "Desconocido",
            source: "Internet Archive · archive.org/details/" + item.identifier,
            poster: "https://archive.org/services/img/" + encodeURIComponent(item.identifier),
            description: item.description,
            video_url: files.video,
            subtitles: files.subtitles,
            episodes: [],
          } as unknown as NonNullable<Json>,
        },
        { onConflict: "identifier", ignoreDuplicates: true },
      );
      if (error) throw error;
      queued++;
    } catch {
      failed.push(item.title);
    }
  }
  return { published, queued, failed };
}

// Carga por pasos: el panel llama una y otra vez con el siguiente paso hasta que "next" es null.
export async function runSeedStep(step: number) {
  try {
    return await seedStep(step);
  } catch (error) {
    // Los errores de la base de datos no son instancias de Error: se convierten para que el
    // panel muestre el motivo real.
    const e = error as { message?: string; details?: string };
    throw new Error(
      `Paso ${step + 1}: ${e?.message ?? String(error)}${e?.details ? " (" + e.details + ")" : ""}`,
    );
  }
}

async function seedStep(step: number) {
  const seed = await loadChannelSeed();
  const channelSteps = Math.ceil(seed.channels.length / CHANNEL_SLICE);
  const total = channelSteps + 4;
  if (step < channelSteps) {
    if (step === 0) {
      await seedCountries(seed.countries);
      await hideUnofficial(seed.hidden ?? []);
    }
    const from = step * CHANNEL_SLICE;
    const done = await seedChannelSlice(seed.channels.slice(from, from + CHANNEL_SLICE));
    return {
      next: step + 1,
      total,
      message: `Canales del mundo: ${Math.min(from + done, seed.channels.length)} de ${seed.channels.length}…`,
    };
  }
  if (step === channelSteps) {
    const spain = await seedTdtChannels();
    return {
      next: step + 1,
      total,
      message: `Canales de TDTChannels (España): ${spain}. Ahora, películas y series…`,
    };
  }
  if (step === channelSteps + 1) {
    const r = await seedVod("publish");
    return {
      next: step + 1,
      total,
      message: `Películas publicadas: ${r.published}.${r.failed.length ? " Sin vídeo: " + r.failed.join(", ") + "." : ""}`,
      published: r.published,
    };
  }
  if (step === channelSteps + 2) {
    const r = await seedVod("series");
    return {
      next: step + 1,
      total,
      message: `Series publicadas: ${r.published}.${r.failed.length ? " Sin vídeo: " + r.failed.join(", ") + "." : ""}`,
    };
  }
  const r = await seedVod("review");
  return {
    next: null,
    total,
    message: `Catálogo base cargado. ${seed.channels.length} canales del mundo y ${r.queued} títulos pendientes de revisión en la cola.`,
    queued: r.queued,
  };
}
