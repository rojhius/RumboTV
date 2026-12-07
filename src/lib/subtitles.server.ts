import type { Media } from "./catalog";
export async function resolveSubtitles(items: Media[]): Promise<Media[]> {
  const privatePaths = items
    .flatMap((i) => i.subtitles)
    .filter((s) => s.url.startsWith("storage://subtitles/"));
  if (!privatePaths.length) return items;
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const paths = [...new Set(privatePaths.map((s) => s.url.slice("storage://subtitles/".length)))];
  const { data, error } = await db.storage.from("subtitles").createSignedUrls(paths, 3600);
  if (error) throw error;
  const map = new Map((data ?? []).map((s) => [s.path, s.signedUrl]));
  return items.map((i) => ({
    ...i,
    subtitles: i.subtitles.map((s) => ({
      ...s,
      url: s.url.startsWith("storage://subtitles/")
        ? (map.get(s.url.slice("storage://subtitles/".length)) ?? "")
        : s.url,
    })),
  }));
}
