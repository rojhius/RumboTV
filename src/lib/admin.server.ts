import { supabaseAdmin as db } from "@/integrations/supabase/client.server";
import { canPublish, allowedChannel } from "./catalog";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
const payloadSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  title: z.string().optional(),
  country: z.string().optional(),
  languages: z.array(z.string()).optional(),
  categories: z.array(z.string()).optional(),
  logo: z.string().optional(),
  streams: z
    .array(
      z.object({
        url: z.string().url(),
        quality: z.string(),
        priority: z.number(),
        source: z.string(),
      }),
    )
    .optional(),
  audio: z.string().optional(),
  license: z.string().optional(),
  author: z.string().optional(),
  source: z.string().optional(),
  video_url: z.string().optional(),
  poster: z.string().optional(),
  year: z.number().nullable().optional(),
  description: z.string().optional(),
  vod_id: z.string().optional(),
  subtitles: z
    .array(z.object({ url: z.string(), language: z.string(), label: z.string() }))
    .optional(),
  subtitle: z.string().optional(),
  episodes: z
    .array(
      z.object({
        title: z.string(),
        season: z.number(),
        number: z.number(),
        video_url: z.string(),
      }),
    )
    .optional(),
});
export async function publishQueue(
  row: Database["public"]["Tables"]["import_queue"]["Row"],
  overrides: {
    license?: string | undefined;
    audio?: string | undefined;
    subtitle?: string | undefined;
    video_url?: string | undefined;
    author?: string | undefined;
    source?: string | undefined;
  },
) {
  const p = payloadSchema.parse(row.payload);
  if (overrides.video_url) p.video_url = overrides.video_url;
  if (overrides.author) p.author = overrides.author;
  if (overrides.source) p.source = overrides.source;
  if (row.kind === "channel") {
    const block = await fetch("https://iptv-org.github.io/api/blocklist.json", {
      signal: AbortSignal.timeout(12000),
    });
    if (!block.ok) throw new Error("No se ha podido comprobar la lista de bloqueo.");
    const blocked = new Set(((await block.json()) as { channel: string }[]).map((x) => x.channel));
    const id = p.id ?? row.identifier;
    const signals = p.streams ?? [];
    if (
      !allowedChannel(
        { id, categories: p.categories ?? [] },
        blocked,
        signals.map((s) => s.url),
      )
    )
      throw new Error("El canal está bloqueado o no tiene señal HTTPS.");
    const { error } = await db.from("channels").upsert({
      id,
      name: p.name ?? row.title,
      country: p.country ?? "ES",
      languages: p.languages ?? ["und"],
      categories: p.categories ?? ["general"],
      logo: p.logo ?? "",
      rank: 1000,
    });
    if (error) throw error;
    const { error: streamError } = await db.from("streams").upsert(
      signals.filter((s) => s.url.startsWith("https://")).map((s) => ({ ...s, channel_id: id })),
      { onConflict: "channel_id,url" },
    );
    if (streamError) throw streamError;
    await db.from("countries").upsert(
      {
        code: p.country ?? "ES",
        name: new Intl.DisplayNames(["es"], { type: "region" }).of(p.country ?? "ES") ?? "España",
        continent: "Otros",
      },
      { onConflict: "code", ignoreDuplicates: true },
    );
  } else {
    const audio = overrides.audio ?? p.audio ?? "und";
    const license = overrides.license ?? p.license ?? "";
    const subtitle = overrides.subtitle ?? p.subtitle;
    const subtitles = subtitle
      ? [{ url: subtitle, language: "spa", label: "Castellano" }]
      : (p.subtitles ?? []);
    if (
      !canPublish(
        row.kind,
        audio,
        license,
        subtitles.some((s) => s.language === "spa"),
      )
    )
      throw new Error("Hace falta licencia y audio permitido o subtítulos en castellano.");
    if (!p.video_url?.startsWith("https://")) throw new Error("Falta una URL HTTPS del vídeo.");
    if (!p.author || !p.source) throw new Error("Debes indicar el autor y la fuente.");
    if (
      row.kind === "series" &&
      !["spa", "cat", "val"].includes(audio) &&
      p.episodes &&
      p.episodes.length > 1
    )
      throw new Error(
        "Revisa y añade los subtítulos de cada episodio por separado antes de publicar la serie.",
      );
    const values = {
      identifier: row.identifier,
      title: p.title ?? row.title,
      kind: row.kind,
      year: p.year ?? null,
      audio,
      license,
      author: p.author,
      source: p.source,
      video_url: p.video_url,
      poster: p.poster ?? "",
      description: p.description ?? "",
      status: "published",
    };
    let id = p.vod_id;
    if (id) {
      const { error } = await db.from("vod_items").update(values).eq("id", id);
      if (error) throw error;
    } else {
      const { data: v, error } = await db
        .from("vod_items")
        .upsert(values, { onConflict: "identifier" })
        .select("id")
        .single();
      if (error || !v) throw new Error("No se ha podido publicar");
      id = v.id;
    }
    if (subtitles.length) {
      const { error } = await db
        .from("subtitles")
        .insert(subtitles.map((s) => ({ ...s, vod_id: id! })));
      if (error) throw error;
    }
    if (p.episodes?.length) {
      const { error } = await db.from("episodes").upsert(
        p.episodes.map((e) => ({ ...e, series_id: id! })),
        { onConflict: "series_id,season,number" },
      );
      if (error) throw error;
    }
  }
  const { error } = await db.from("import_queue").update({ status: "approved" }).eq("id", row.id);
  if (error) throw error;
  return { ok: true };
}
